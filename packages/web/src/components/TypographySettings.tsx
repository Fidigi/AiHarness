import { useState, useSyncExternalStore } from 'react';
import { familyName } from '../store/typography';
import { Icon } from './Icon';
import './typography-settings.css';

const messages = {
  en: {
    title: 'Fonts and layout', local: 'Use one font installed on this device. Apply with Enter or by leaving the field; unavailable fonts use the default stack.',
    ui: 'Interface font', mono: 'Monospace font', defaultFamily: 'System default',
    uiWeight: 'Interface font weight', monoWeight: 'Monospace font weight', resetUi: 'Reset interface font', resetMono: 'Reset monospace font',
    invalid: 'Enter one font name (up to 80 letters, numbers, spaces, dots, underscores, plus or hyphen).',
    chatSize: 'Conversation text size', follow: 'Follows interface size; Terminal stays at 13 px.',
    separate: 'Applies to conversation text and drafts; Terminal uses one pixel less.',
    resetChat: 'Reset conversation text size', resetWidth: 'Reset content width', resetBase: 'Reset interface text size',
  },
  fr: {
    title: 'Polices et disposition', local: 'Utilisez une police installée sur cet appareil. Validez avec Entrée ou quittez le champ ; une police indisponible est remplacée par la police par défaut.',
    ui: 'Police de l’interface', mono: 'Police à chasse fixe', defaultFamily: 'Police système',
    uiWeight: 'Graisse de la police de l’interface', monoWeight: 'Graisse de la police à chasse fixe', resetUi: 'Réinitialiser la police de l’interface', resetMono: 'Réinitialiser la police à chasse fixe',
    invalid: 'Saisissez un seul nom de police (80 lettres, chiffres, espaces, points, tirets, tirets bas ou signes plus au maximum).',
    chatSize: 'Taille du texte de la conversation', follow: 'Suit la taille de l’interface ; le terminal reste à 13 px.',
    separate: 'S’applique au texte de la conversation et aux brouillons ; le terminal utilise un pixel de moins.',
    resetChat: 'Réinitialiser la taille du texte de la conversation', resetWidth: 'Réinitialiser la largeur du contenu', resetBase: 'Réinitialiser la taille du texte de l’interface',
  },
} as const;

type Copy = typeof messages.en | typeof messages.fr;
export const typographyMessages = (locale: string) => locale.startsWith('fr') ? messages.fr : messages.en;

export function TypographyReset({ label, reset }: { label: string; reset: () => void }) {
  return <button type="button" className="typography-reset" aria-label={label} title={label} onClick={reset}><Icon name="refresh" /></button>;
}

function FontRow({ kind, copy, family, weight }: { kind: 'ui' | 'mono'; copy: Copy; family: string; weight: number }) {
  const [draft, setDraft] = useState<string>();
  const [incorrect, setIncorrect] = useState(false);
  const label = copy[kind], weightKey = `${kind}Weight` as const, id = `appearance-font-${kind}`;
  const commit = () => {
    if (draft === undefined) return;
    const name = familyName(draft);
    if (draft.trim() && !name) { setIncorrect(true); return; }
    window.aihTypography.update({ [kind]: name });
    setDraft(undefined);
  };
  return <div className={`typography-font ${kind}`}>
    <div className="typography-row">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" maxLength={80} value={draft ?? family} placeholder={copy.defaultFamily}
        autoComplete="off" spellCheck={false} aria-invalid={incorrect || undefined}
        aria-describedby={incorrect ? `${id}-error` : 'appearance-local-fonts'}
        onChange={event => { setIncorrect(false); setDraft(event.target.value); }} onBlur={commit}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); commit(); }
        }} />
      <TypographyReset label={kind === 'ui' ? copy.resetUi : copy.resetMono} reset={() => {
        setIncorrect(false); setDraft(undefined);
        window.aihTypography.update({ [kind]: '', [weightKey]: 400 });
      }} />
    </div>
    {incorrect && <p id={`${id}-error`} className="settings-help" role="alert">{copy.invalid}</p>}
    <label htmlFor={`${id}-weight`}>{copy[weightKey]}: <output htmlFor={`${id}-weight`}>{weight}</output></label>
    <input id={`${id}-weight`} type="range" min="100" max="600" step="100" value={weight}
      onChange={event => window.aihTypography.update({ [weightKey]: Number(event.target.value) })} />
  </div>;
}

export default function TypographySettings({ locale, interfaceSize }: { locale: string; interfaceSize: number }) {
  const { getSnapshot, subscribe, update } = window.aihTypography;
  const fonts = useSyncExternalStore(subscribe, getSnapshot);
  const copy = typographyMessages(locale);
  return <fieldset className="typography-settings">
    <legend>{copy.title}</legend>
    <p id="appearance-local-fonts" className="settings-help">{copy.local}</p>
    {(['ui', 'mono'] as const).map(kind => <FontRow key={kind} kind={kind} copy={copy} family={fonts[kind]} weight={fonts[`${kind}Weight`]} />)}
    <div className="typography-row">
      <label htmlFor="appearance-chat-size">{copy.chatSize}: <output htmlFor="appearance-chat-size">{fonts.chatSize ?? interfaceSize}px</output></label>
      <TypographyReset label={copy.resetChat} reset={() => update({ chatSize: undefined })} />
    </div>
    <input id="appearance-chat-size" type="range" min="12" max="24" value={fonts.chatSize ?? interfaceSize}
      aria-describedby="appearance-chat-size-help" onChange={event => update({ chatSize: Number(event.target.value) })} />
    <p className="settings-help" id="appearance-chat-size-help">{fonts.chatSize === undefined ? copy.follow : copy.separate}</p>
  </fieldset>;
}
