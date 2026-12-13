import base from './session-title-production.config';
export default { ...base, testIgnore: [], testMatch: ["interaction-live-boundary.spec.ts", "chat.spec.ts", "visual.spec.ts", "keyboard-responsive.spec.ts"] };
