/* TurboBLOCK · lo que has ocultado en esta página: contar qué es cada cosa y señalarla.
 * Lo usa la ventanita («3 ocultos aquí»); se inyecta al pedirlo. */
(() => {
  if (globalThis.__turboblockHidden) return;

  const find = (sel) => { try { return [...document.querySelectorAll(sel)]; } catch { return []; } };
  const short = (s) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > 44 ? s.slice(0, 42).trimEnd() + '…' : s; };
  const frame = (e) => {
    let h = '';
    try { h = new URL(e.src).hostname.replace(/^www\./, ''); } catch { /* sin dirección */ }
    return h ? `Un marco de ${h}` : 'Un marco (suele ser un anuncio)';
  };

  /** Qué es, dicho para alguien que no ve el código. */
  function what(e) {
    if (e.localName === 'iframe') return frame(e);
    if (e.localName === 'video') return 'Un vídeo';
    const img = e.localName === 'img' ? e : null;
    const text = short(e.textContent || '');
    if (!img && text) return `«${text}»`;
    const inner = img || e.querySelector('iframe,video,img,svg');
    if (!inner) return 'Un hueco sin texto';
    if (inner.localName === 'iframe') return frame(inner);
    if (inner.localName === 'video') return 'Un vídeo';
    const alt = short(inner.getAttribute('alt') || '');
    return alt ? `Una imagen: «${alt}»` : 'Una imagen';
  }

  const describe = (sels) => sels.map((sel) => { const l = find(sel); return { sel, n: l.length, what: l.length ? what(l[0]) : '' }; });

  let mark = null, stop = null;
  /** Lo enseña unos segundos con un marco alrededor y lo vuelve a ocultar. */
  function point(sel) {
    stop?.();
    const css = globalThis.__turboblockCosmetic;
    if (!css?.show) return false;
    css.show(sel);
    const l = find(sel).slice(0, 40);
    if (!l.length) { css.hide(sel); return false; }
    l[0].scrollIntoView({ block: 'center' });
    mark = document.createElement('turboblock-marca');
    const root = mark.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>div{position:fixed;pointer-events:none;z-index:2147483646;box-sizing:border-box;border:3px solid #eef0f3;outline:2px solid #101216;border-radius:3px}</style>`;
    document.documentElement.append(mark);
    const boxes = l.map(() => root.appendChild(document.createElement('div')));
    const draw = () => l.forEach((e, i) => {
      const r = e.getBoundingClientRect();
      Object.assign(boxes[i].style, { left: r.left - 3 + 'px', top: r.top - 3 + 'px', width: r.width + 6 + 'px', height: r.height + 6 + 'px' });
    });
    draw();
    const every = setInterval(draw, 60);
    const end = setTimeout(() => stop?.(), 3000);
    stop = (keep) => { clearInterval(every); clearTimeout(end); mark?.remove(); mark = stop = null; if (!keep) css.hide(sel); };
    return true;
  }

  /** «Volver a mostrar»: aparece ya, sin recargar. */
  function show(sel) {
    stop?.();
    globalThis.__turboblockCosmetic?.show?.(sel);
  }

  globalThis.__turboblockHidden = { describe, point, show };
})();
