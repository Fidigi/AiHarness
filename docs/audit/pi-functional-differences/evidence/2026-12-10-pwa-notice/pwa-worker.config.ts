import display from './pwa-notice.config';
export default { ...display, use: { ...display.use, serviceWorkers: 'allow' } };
