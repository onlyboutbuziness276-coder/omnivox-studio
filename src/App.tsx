import { detectCapabilities } from './platform/capabilities';

export function App() {
  const capabilities = detectCapabilities();

  return (
    <main className="shell">
      <h1>
        Omni<span>Vox</span> Studio
      </h1>
      <section className="panel">
        <h2>Device check</h2>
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
        <p>This checks browser support only. Recording arrives in the next stage.</p>
      </section>
    </main>
  );
}
