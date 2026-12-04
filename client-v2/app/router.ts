import EmberRouter from '@embroider/router';
import config from 'client-v2/config/environment';

export default class Router extends EmberRouter {
  location = config.locationType;
  rootURL = config.rootURL;
}

Router.map(function () {
  // The app is the index route (the whole app is one page); the rest are pages around it.
  this.route('about');
  this.route('tutorial');
});
