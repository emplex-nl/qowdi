// Small parts of the forms for a mailbox
import { Btn, Field } from './ui.jsx';

export const quiet = { autoComplete: 'off', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false, 'data-1p-ignore': '', 'data-lpignore': 'true' };
export const secret = { ...quiet, type: 'password', autoComplete: 'new-password' };
export const Ends = ({ busy, label = 'Save' }) => <div className="ends"><Btn main disabled={busy}>{busy ? 'Trying it…' : label}</Btn></div>;
export const Name = ({ box }) => <Field label="Name" hint={box ? undefined : 'Optional'} name="name" maxLength={60} defaultValue={box?.name} autoComplete="off" />;
export const Server = ({ what, field, at, port, need = true }) => <div className="pair"><Field label={`${what} server`} name={`${field}Host`} required={need} defaultValue={at?.[0]} placeholder={`${field}.example.com`} {...quiet} /><Field label="Port" name={`${field}Port`} inputMode="numeric" defaultValue={at?.[1] || port} {...quiet} /></div>;
