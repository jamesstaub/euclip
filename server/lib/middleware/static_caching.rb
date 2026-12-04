# Cache headers and validators for the client files that ActionDispatch::Static serves from public/
# (the built Ember app). Sits in front of Static; only touches a response that Static produced
# (a Rack::Files response always carries Last-Modified, a controller's does not).
#
#   /assets/<name>-<hash>.<ext>   content-hashed by the build: cached for a year, never revalidated
#   /samples/*                    built-in sample sounds, no hash in the name: a week
#   /favicon.ico, /icons/*        no hash in the name: a day
#   everything else (index.html,  must be revalidated every time (Cache-Control: no-cache), which costs a
#   robots.txt, ...)              304 with no body when nothing changed, and makes a new deploy visible
#                                 at once: index.html is what names the current hashed files
#
# Static sends no ETag, so a weak one is made from the file's size and modification time (and the
# encoding, because a .br or .gz file stands in for the same URL); Rack::ConditionalGet, placed in front
# of this middleware, answers If-None-Match / If-Modified-Since with 304.
class StaticCaching
  YEAR = 31_536_000
  FINGERPRINTED = %r{\A/assets/[^/]+-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+\z}.freeze
  LIFETIMES = [
    [%r{\A/samples/}, 604_800],
    [%r{\A/(?:favicon\.ico|icons/)}, 86_400]
  ].freeze

  def initialize(app)
    @app = app
  end

  def call(env)
    status, headers, body = @app.call(env)
    return [status, headers, body] unless [200, 304].include?(status) && headers["Last-Modified"]

    headers["Cache-Control"] = cache_control(env["PATH_INFO"].to_s)
    headers["ETag"] ||= etag(headers) if headers["Content-Length"]
    [status, headers, body]
  end

  private

  def cache_control(path)
    return "public, max-age=#{YEAR}, immutable" if FINGERPRINTED.match?(path)

    _, seconds = LIFETIMES.find { |pattern, _| pattern.match?(path) }
    seconds ? "public, max-age=#{seconds}" : "no-cache"
  end

  def etag(headers)
    mtime = Time.httpdate(headers["Last-Modified"]).to_i
    %(W/"#{headers['Content-Length'].to_i.to_s(16)}-#{mtime.to_s(16)}-#{headers['Content-Encoding'] || 'identity'}")
  rescue ArgumentError
    nil
  end
end
