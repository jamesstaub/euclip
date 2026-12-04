import Controller from '@ember/controller';
import { service } from '@ember/service';
import type RouterService from '@ember/routing/router-service';

/** The routes that are pages around the app: they are shown in place of it, so they never start it. */
export const META_ROUTES: readonly string[] = ['about', 'tutorial'];

export default class ApplicationController extends Controller {
  @service declare router: RouterService;

  /** An About or Tutorial page is showing: the app (which boots the audio and loads a project) is not. */
  get metaPage(): boolean {
    return META_ROUTES.includes(this.router.currentRouteName ?? '');
  }
}
