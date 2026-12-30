// iPhone build opened in Safari: explain how to install it first. On iOS a Home Screen web app gets its
// own storage, separate from Safari's, so entries typed in a Safari tab wouldn't be in the installed app.
import { isIOS, SKIP_INSTALL } from './install'

export default function InstallGuide({ onContinue }) {
  const ios = isIOS()
  function stay() {
    try { sessionStorage.setItem(SKIP_INSTALL, '1') } catch { /* private mode: just continue */ }
    onContinue()
  }
  return (
    <main className="app install-guide">
      <img className="install-logo" src={`${import.meta.env.BASE_URL}apple-touch-icon-180x180.png`} alt="" width="96" height="96" />
      <h1>Install Flouss</h1>
      {ios ? (
        <>
          <p className="lead">Add Flouss to your Home Screen. It then opens like an app, works offline, and keeps your data on this iPhone only.</p>
          <ol className="steps">
            <li>Tap <b>Share</b> in Safari (on recent iOS it’s in the <b>•••</b> menu).</li>
            <li>Tap <b>Add to Home Screen</b>. Leave <b>Open as Web App</b> on, then tap <b>Add</b>.</li>
            <li>Open <b>Flouss</b> from your Home Screen, on Wi-Fi the first time: it downloads its smart-categories model once (about 135 MB).</li>
          </ol>
        </>
      ) : (
        <p className="lead">This is the iPhone version of Flouss. Open this page in <b>Safari on your iPhone</b>, then add it to your Home Screen.</p>
      )}
      <p className="group-footer">The installed app keeps its data separately from Safari: anything entered in this Safari tab won’t be in it.</p>
      <ul className="group">
        <li className="cell"><button type="button" className="cell-action" onClick={stay}>Continue in the Browser</button></li>
      </ul>
    </main>
  )
}
