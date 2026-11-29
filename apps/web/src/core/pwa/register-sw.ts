/**
 * Isolates the PWA virtual-module import so unit tests never have to resolve it.
 * Loaded lazily, only by the production registration path.
 */
export { registerSW } from 'virtual:pwa-register'
