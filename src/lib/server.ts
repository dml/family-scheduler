import 'server-only';
import { env } from './env';
import { buildServices, type Services } from './factory';

/** The app's services, built once per server process. DATA_BACKEND picks Google or local JSON files. */
let services: Services | undefined;

export function getServices(): Services {
  services ??= buildServices(env());
  return services;
}
