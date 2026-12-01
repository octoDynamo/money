export default function App() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches

  return (
    <main>
      <h1>Money Tracker</h1>
      <p>{standalone ? 'Running as installed app ✅' : 'Running in browser — add to Home Screen'}</p>
    </main>
  )
}