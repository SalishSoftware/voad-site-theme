// Site Settings, joined back into one object. The editor keeps them in short files
// (one per Site Settings page in admin/config.yml): src/data/site.json, menus.json, mailchimp.json.
import { data } from './data';

const site = { nav: [], hosts: [], ...data('site'), ...data('menus'), mailchimp: data('mailchimp') } as Record<string, any>;
export default site;
