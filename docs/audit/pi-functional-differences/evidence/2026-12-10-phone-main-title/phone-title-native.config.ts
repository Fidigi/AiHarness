import base from './session-title-production.config';
export default { ...base, testMatch: 'conversation-live.spec.ts', projects: base.projects?.map(project => ({ ...project, use: { ...project.use, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } })) };
