/* Render a page of a Ted PDF inside the current browser. No uploads or AI calls. */
import { getDocument, GlobalWorkerOptions } from "./vendor/ted-pdf-4.10.38/pdf.min.mjs";
GlobalWorkerOptions.workerSrc = new URL("./vendor/ted-pdf-4.10.38/pdf.worker.min.mjs", import.meta.url).href;

const maxBytes = 24 * 1024 * 1024;
async function load(url, signal) {
  const response = await fetch(url, { signal, redirect: "error", cache: "no-store", referrerPolicy: "no-referrer", mode: "same-origin" });
  if (!response.ok) throw Error("Няма достъп до PDF файла. Поискайте нова връзка от Тед.");
  if (!/^application\/pdf\b/i.test(response.headers.get("content-type") || "")) throw Error("Файлът не е PDF.");
  const large = "Файлът е над 24 MB. Изберете по-малък PDF.";
  if (+response.headers.get("content-length") > maxBytes) throw Error(large);
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw Error(large); }
    chunks.push(value);
  }
  return new Blob(chunks, {type:"application/pdf"});
}

async function render(pdf, pageNo) {
  const canvas = document.createElement("canvas");
  const job = getDocument({data: await pdf.arrayBuffer(), isEvalSupported: false, enableXfa: false,
    stopAtErrors: true, maxImageSize: 24000000, useSystemFonts: true, verbosity: 0});
  try {
    const doc = await job.promise;
    const page = await doc.getPage(pageNo);
    const natural = page.getViewport({scale:1});
    const scale = Math.min(3000 / Math.max(natural.width, natural.height),
      Math.sqrt(6500000 / (natural.width * natural.height)));
    const viewport = page.getViewport({scale});
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({canvasContext:canvas.getContext("2d"), viewport, background:"#fff"}).promise;
    const png = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!png || !png.size) throw Error("PNG");
    return {png, total: doc.numPages};
  } finally {
    canvas.width = canvas.height = 0;
    await job.destroy();
  }
}

export function preview(box, url, title, view, follow) {
  const controller = new AbortController();
  const status = document.createElement("span");
  status.setAttribute("role","status");
  const root = box.closest(".nda-list") || box.parentElement;
  let pdf, objectUrl, page = 1, total = 0, pending = false;
  function release() { if (objectUrl) URL.revokeObjectURL(objectUrl); objectUrl = null; }
  const life = new MutationObserver(() => {
    if (box.isConnected) return;
    life.disconnect(); controller.abort(); release(); pdf = null;
  });
  life.observe(root, {childList:true,subtree:true});
  function button(label, fn) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label; b.onclick = fn;
    return b;
  }
  async function show(index) {
    if (pending || controller.signal.aborted) return;
    pending = true;
    box.replaceChildren(status);
    status.textContent = "Подготвям снимка на стр. " + index + "…";
    release();
    try {
      if (!pdf) {
        const timeout = setTimeout(()=>controller.abort(), 45000);
        try { pdf = await load(url, controller.signal); } finally { clearTimeout(timeout); }
      }
      const result = await render(pdf, index);
      if (!box.isConnected) return;
      page = index; total = result.total;
      if (total === 1) pdf = null;
      objectUrl = URL.createObjectURL(result.png);
      const name = title + (total > 1 ? "-str-" + page : "") + ".png";
      const full = button("", ()=>view([{name:title + ".pdf", url:new URL(url, location.href).href}],0)); /* клик върху страницата → целият документ, всички страници една под друга */
      full.className = "ted-png-full";
      full.setAttribute("aria-label","Отвори целия документ, стр. " + page);
      const img = document.createElement("img");
      img.alt = "Снимка на " + title + ", стр. " + page; img.src = objectUrl;
      full.append(img);
      const download = document.createElement("a");
      download.href = objectUrl; download.download = name;
      download.textContent = "Изтегли PNG";
      const bar = document.createElement("div");
      bar.className = "ted-png-bar";
      if (total > 1) {
        const prev = button("‹",()=>show(page-1)), next = button("›",()=>show(page+1));
        prev.setAttribute("aria-label","Предишна страница"); prev.disabled = page === 1;
        next.setAttribute("aria-label","Следваща страница"); next.disabled = page === total;
        status.textContent = page + " / " + total;
        bar.append(prev, status, next);
      }
      bar.append(download);
      box.replaceChildren(full,bar);
      follow();
    } catch (e) {
      if (!box.isConnected) return;
      status.textContent = e.name === "PasswordException" ? "PDF файлът е защитен с парола." :
        (/^[А-Я]/.test(e.message || "") ? e.message : "Неуспешна обработка. PDF файлът остава достъпен от връзката.");
      box.replaceChildren(status);
      if (!controller.signal.aborted) box.append(button("Опитай пак",()=>show(index)));
    } finally { pending = false; }
  }
  show(1);
}

/* Преглед на целия PDF: всички страници една под друга, по ширината на екрана (на iPhone вграденият преглед реже страницата) */
export async function pages(box, url) {
  const note = document.createElement("div"); note.className = "vmsg"; note.textContent = "Отварям документа…"; box.replaceChildren(note);
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 60000);
  let job, doc;
  try {
    const pdf = await load(url, controller.signal);
    job = getDocument({data: await pdf.arrayBuffer(), isEvalSupported: false, enableXfa: false, useSystemFonts: true, verbosity: 0});
    doc = await job.promise;
    if (!box.isConnected) return job.destroy();
    const first = (await doc.getPage(1)).getViewport({scale:1});
    box.replaceChildren();
    const draw = async (holder) => {
      if (holder.dataset.on) return; holder.dataset.on = "1";
      const page = await doc.getPage(+holder.dataset.page), natural = page.getViewport({scale:1});
      holder.style.aspectRatio = natural.width + " / " + natural.height;
      const want = Math.min(holder.clientWidth * Math.min(3, (devicePixelRatio || 1) * 1.5), 2400), viewport = page.getViewport({scale: want / natural.width});
      const canvas = document.createElement("canvas"); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      await page.render({canvasContext: canvas.getContext("2d"), viewport, background: "#fff"}).promise;
      holder.replaceChildren(canvas);
    };
    const clear = (holder) => { if (!holder.firstChild) return; const c = holder.querySelector("canvas"); if (c) c.width = c.height = 0; holder.replaceChildren(); delete holder.dataset.on; };
    const seen = new IntersectionObserver((list) => list.forEach((x) => x.isIntersecting ? draw(x.target).catch(() => {}) : doc.numPages > 6 && clear(x.target)), {root: box.closest(".vb"), rootMargin: "900px 0px"});
    for (let n = 1; n <= doc.numPages; n++) {
      const holder = document.createElement("div"); holder.className = "vpage"; holder.dataset.page = n; holder.setAttribute("aria-label", "Страница " + n + " от " + doc.numPages);
      holder.style.aspectRatio = first.width + " / " + first.height; box.append(holder); seen.observe(holder);
    }
    const life = new MutationObserver(() => { if (box.isConnected) return; life.disconnect(); seen.disconnect(); job.destroy(); });
    life.observe(document.body, {childList: true, subtree: true});
  } catch (e) {
    note.textContent = e.name === "PasswordException" ? "PDF файлът е защитен с парола." : /^[А-Я]/.test(e.message || "") ? e.message : "Документът не се отвори. Натиснете „Изтегли“.";
    box.replaceChildren(note);
  } finally { clearTimeout(timer); }
}
