// Onboarding, korak CV: PDF se čita u browseru (pdf.js), tekst ide na server zajedno sa fajlom.
import { pdfToMarkdown } from '/cv-extract.js';

const form = document.getElementById('obCv');
const input = document.getElementById('cvFile');
const out = document.getElementById('cvText');
const status = document.getElementById('cvStatus');
const drop = input && input.closest('.ob-drop');
const PDFJS = '/vendor/pdfjs/';
let reading = null;

async function read(f) {
  status.textContent = 'Čitam ' + f.name + '…';
  drop && drop.classList.add('busy');
  try {
    const pdfjs = await import(PDFJS + 'pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
    out.value = await pdfToMarkdown(pdfjs, new Uint8Array(await f.arrayBuffer()));
    if (out.value.trim().length < 100) {
      // Skeniran CV: PDF je slika, u njemu nema teksta.
      status.textContent = f.name + ' je slika, bez teksta. Nalepi tekst CV-a ispod ili nastavi, pa popuni ručno.';
      const d = form.querySelector('details'); if (d) d.open = true;
    } else {
      status.textContent = f.name + ' je pročitan. Klikni „Pročitaj CV“.';
      drop && drop.classList.add('ok');
    }
  } catch (e) {
    status.textContent = 'Nisam uspeo da pročitam PDF. Nalepi tekst CV-a ispod.';
    const d = form.querySelector('details'); if (d) d.open = true;
  } finally {
    drop && drop.classList.remove('busy');
  }
}

if (input && out && form) {
  input.addEventListener('change', () => { const f = input.files && input.files[0]; if (f) reading = read(f); });
  ['dragover', 'dragenter'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f && f.type === 'application/pdf') { const dt = new DataTransfer(); dt.items.add(f); input.files = dt.files; reading = read(f); }
  });
  form.addEventListener('submit', async (e) => {
    if (form.dataset.go) return;
    e.preventDefault();
    if (reading) await reading;
    if (!out.value.trim() && !(input.files && input.files[0])) { status.textContent = 'Izaberi PDF ili nalepi tekst CV-a.'; return; }
    const btn = form.querySelector('.ob-next');
    if (btn) { btn.disabled = true; btn.textContent = 'Čitam CV i popunjavam profil…'; }
    form.dataset.go = '1';
    form.submit();
  });
}
