import type { ExtensionFactory, TerminalComponentFactory } from '@ai-harness/core';

export function registerReviewPanel(owner: string): ExtensionFactory {
  const factory: TerminalComponentFactory<number> = control => {
    let count = 0;
    const advance = () => { count += 1; control.requestRender(); };
    return {
      render: () => [`Native ${owner} count ${count}`],
      handleInput: key => { if (key === 'j') advance(); else if (key === '\r') control.complete(count); },
      renderWeb: () => ({ owner, count }),
      handleWebMessage: message => { if (message === 'increment') advance(); },
    };
  };
  const options = { title: `Review panel ${owner}`, web: { entry: 'card.mjs' } };
  return api => api.registerCommand('review-panel', {
    description: `Review owner ${owner}`,
    async handler(_args, context) {
      if (await context.openWebPanel?.(factory, options)) return;
      if (context.requestTerminalComponent) await context.requestTerminalComponent(factory, options);
    },
  });
}
