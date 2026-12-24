import { RecorderPanel } from './features/RecorderPanel';
import { detectCapabilities } from './platform/capabilities';

export function App() {
  const capabilities = detectCapabilities();

  return (
    <main className="shell">
      <h1>
        Omni<span>Vox</span> Studio
      </h1>
      <RecorderPanel />
      <details className="panel">
        <summary>Device check</summary>
        <ul>
          {capabilities.map((c) => (
            <li key={c.name}>
              <span>{c.name}</span>
              <strong className={c.supported ? 'ok' : 'missing'}>
                {c.supported ? 'Available' : 'Missing'}
              </strong>
            </li>
          ))}
        </ul>
        <p>This checks browser support only.</p>
      </details>
    </main>
  );
}
