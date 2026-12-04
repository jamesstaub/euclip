require 'rack'
require 'time'
require_relative '../../lib/middleware/static_caching'

# StaticCaching in front of a stand-in for ActionDispatch::Static: a response with Last-Modified is a
# static file, one without is a controller's. Rack::ConditionalGet is wired as in production.rb.
RSpec.describe StaticCaching do
  let(:mtime) { Time.utc(2026, 12, 1, 10, 0, 0) }
  let(:static_app) do
    lambda do |env|
      headers = { 'Content-Type' => 'text/plain', 'Content-Length' => '12', 'Last-Modified' => mtime.httpdate }
      headers['Content-Encoding'] = 'br' if env['HTTP_ACCEPT_ENCODING'].to_s.include?('br')
      [200, headers, ['hello world!']]
    end
  end
  let(:app) { Rack::ConditionalGet.new(StaticCaching.new(static_app)) }

  def get(path, headers = {})
    Rack::MockRequest.new(app).get(path, headers)
  end

  it 'caches content-hashed assets for a year, immutable' do
    %w[/assets/main-BRtse49N.js /assets/main-pH7zBb5p.css
       /assets/sources.generated-B3Z6JQY7-CX1KfWZT.js /assets/poppins-latin-400-normal-cpxAROuN.woff2].each do |path|
      expect(get(path).headers['Cache-Control']).to eq('public, max-age=31536000, immutable')
    end
  end

  it 'revalidates index.html, robots.txt and anything else without a hash' do
    %w[/ /index.html /robots.txt /assets/animated.css /assets/main.js].each do |path|
      expect(get(path).headers['Cache-Control']).to eq('no-cache')
    end
  end

  it 'gives the unversioned samples a week and the icons a day' do
    expect(get('/samples/loop.wav').headers['Cache-Control']).to eq('public, max-age=604800')
    expect(get('/favicon.ico').headers['Cache-Control']).to eq('public, max-age=86400')
    expect(get('/icons/logo.svg').headers['Cache-Control']).to eq('public, max-age=86400')
  end

  it 'adds a weak ETag that differs per encoding' do
    plain = get('/index.html').headers['ETag']
    brotli = get('/index.html', 'HTTP_ACCEPT_ENCODING' => 'br').headers['ETag']
    expect(plain).to match(%r{\AW/"c-[0-9a-f]+-identity"\z})
    expect(brotli).to match(/-br"\z/)
    expect(plain).not_to eq(brotli)
  end

  it 'answers a matching If-None-Match with 304 and no body' do
    etag = get('/index.html').headers['ETag']
    response = get('/index.html', 'HTTP_IF_NONE_MATCH' => etag)
    expect(response.status).to eq(304)
    expect(response.body).to eq('')
    expect(response.headers['Cache-Control']).to eq('no-cache')
  end

  it 'leaves a response without Last-Modified (a controller\'s) alone' do
    controller = ->(_env) { [200, { 'Content-Type' => 'application/json', 'Cache-Control' => 'private' }, ['{}']] }
    response = Rack::MockRequest.new(StaticCaching.new(controller)).get('/v1/projects')
    expect(response.headers['Cache-Control']).to eq('private')
    expect(response.headers['ETag']).to be_nil
  end
end
