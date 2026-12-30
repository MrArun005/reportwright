import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ReportLeafViewer, ReportLeafDesigner } from '@reportleaf/react';
import sample from '../../report.pw.json';
import orders from '../../data.json';

// The report as last saved, in this browser. In your app: your own API (GET it here, PUT it in save below).
const KEY = 'my-report';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || sample; } catch { return sample; } };

const data = { orders }; // by data source name: the viewer and the designer's preview show these rows

function App() {
  const [design, setDesign] = useState(false);
  const [definition, setDefinition] = useState(load);
  const unsaved = useRef(false);
  const toggle = () => { if (design && unsaved.current && !confirm('Leave without saving your changes?')) return; unsaved.current = false; setDesign(!design); };
  const save = (def) => { localStorage.setItem(KEY, JSON.stringify(def)); setDefinition(def); };
  return (
    <>
      <button onClick={toggle}>{design ? 'View' : 'Design'}</button>
      {design
        ? <ReportLeafDesigner onDirtyChange={(dirty) => { unsaved.current = dirty; }} definition={definition} data={data} fontsUrl="/pw/fonts/" onSave={save} style={{ height: 760 }} />
        : <ReportLeafViewer definition={definition} data={data} fontsUrl="/pw/fonts/" onError={(e) => console.error(e)} style={{ height: 760 }} />}
    </>
  );
}
createRoot(document.getElementById('app')).render(<App />);
