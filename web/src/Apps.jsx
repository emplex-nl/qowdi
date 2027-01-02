import { renderSVG } from 'uqr';
import { copy, useLoad } from './lib.js';
import { Btn, Icon, Loaded, Page } from './ui.jsx';

export const installed = () => matchMedia('(display-mode: standalone)').matches || !!window.qowdiApp;
export const handheld = /iPhone|iPad|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const Get = ({ icon, title, text, children }) => <section className="getapp"><Icon name={icon} size={22} /><div className="stack tight"><h2>{title}</h2>{text && <p className="muted">{text}</p>}{children}</div></section>;
const Line = ({ text, main }) => <><pre className="block">{text}</pre><div><Btn type="button" main={main} onClick={() => copy(text)} icon={<Icon name="copy" size={16} />}>Copy</Btn></div></>;
// A code for the camera that opens this place on your phone
export function Scan({ path = '', children }) {
  const phone = useLoad('devices'); const link = phone.data?.links?.[0]; const url = link && link.url.replace(/\/$/, '') + path;
  return <Loaded of={phone}>{() => link ? <div className="scan"><img className="qr" alt={`Code that opens ${url}`} src={`data:image/svg+xml,${encodeURIComponent(renderSVG(url, { border: 2 }))}`} /><div className="stack tight">{children || <p>Scan with the camera</p>}<p className="small"><a href={url}>{url}</a></p></div></div> : <p><a href="/settings/security">Turn on access from your devices</a> first</p>}</Loaded>;
}
// Qowdi on every device you have
export function Apps() {
  const files = useLoad('downloads');
  const ios = handheld && !/Android/.test(navigator.userAgent);
  const steps = <ol className="howto"><li>Open Qowdi in Safari</li><li>Tap Share, then Add to Home Screen</li></ol>;
  const mobile = <Get key="phone" icon="phone" title="iPhone and iPad">{ios && files.data?.phone && !(window.qowdiApp && files.data.phone.build <= Number(window.qowdiBuild || 0)) ? <div><Btn type="button" main href={files.data.phone.url}>{window.qowdiApp ? 'Install the new version' : 'Install the app'}</Btn></div> : installed() && handheld ? <p className="muted">You are using it now</p> : handheld ? steps
    : <Scan><ol className="howto"><li>Scan with the camera</li><li>If Safari warns about the certificate, tap Show Details, then visit this website</li><li>Tap Share, then Add to Home Screen</li></ol></Scan>}</Get>;
  const mac = <Get key="mac" icon="laptop" title="Mac" text="Chat and code in the folders on that Mac">{window.qowdiApp === 'mac' ? <p className="muted">You are using it now</p> : <Loaded of={files}>{(d) => d.mac ? <><p>Paste this in Terminal on that Mac</p><Line text={d.mac} main /></> : <p className="muted">Not built on this computer yet</p>}</Loaded>}</Get>;
  const terminal = <Get key="cli" icon="terminal" title="Terminal" text="Chat, code and every setting, on a Mac or on Linux"><Loaded of={files}>{(d) => <><p>Paste this in a terminal</p><Line text={d.terminal} /></>}</Loaded></Get>;
  return <Page title="Get the app">{handheld ? [mobile, mac] : [mac, mobile, terminal]}</Page>;
}
