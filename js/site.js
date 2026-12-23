/* Page behaviour: navigation state, in-view triggers and workflow wires between elements. */
(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function initNav() {
    const nav = document.querySelector('.nav');
    const hero = document.querySelector('.hero');
    if (!nav || !hero) return;
    const update = () => nav.classList.toggle('is-solid', hero.getBoundingClientRect().bottom < nav.offsetHeight + 8);
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }

  /** Toggles "in-view" while visible; elements with data-view="once" keep the class. */
  function initInView() {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        target.classList.toggle('in-view', isIntersecting);
        if (isIntersecting && target.dataset.view === 'once') observer.unobserve(target);
      });
    }, { threshold: 0.3 });
    document.querySelectorAll('[data-view]').forEach((el) => observer.observe(el));
  }

  function wirePath(from, to) {
    if (to.x >= from.x + from.w) {
      const [x0, y0, x1, y1] = [from.x + from.w, from.y + from.h / 2, to.x, to.y + to.h / 2];
      const pull = (x1 - x0) / 2;
      return { ends: [[x0, y0], [x1, y1]], d: `M${x0} ${y0}C${x0 + pull} ${y0} ${x1 - pull} ${y1} ${x1} ${y1}` };
    }
    const x0 = Math.max(from.x, to.x) + 44;
    const [y0, y1] = [from.y + from.h, to.y];
    return { ends: [[x0, y0], [x0, y1]], d: `M${x0} ${y0}L${x0} ${y1}` };
  }

  /**
   * Draws wires inside a [data-wires] container.
   * "fan" connects the first [data-node] with all others, "chain" connects neighbours.
   * A fan collapses to a chain as soon as the nodes are stacked.
   */
  function initWires(container) {
    const nodes = [...container.querySelectorAll('[data-node]')];
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'wires');
    svg.setAttribute('aria-hidden', 'true');
    container.prepend(svg);

    const add = (name, attributes) => {
      const el = document.createElementNS(SVG_NS, name);
      Object.entries(attributes).forEach(([key, value]) => el.setAttribute(key, value));
      svg.append(el);
      return el;
    };

    const render = () => {
      const origin = container.getBoundingClientRect();
      const rects = nodes.map((node) => {
        const r = node.getBoundingClientRect();
        return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
      });
      const isStacked = rects[1].x < rects[0].x + rects[0].w;
      const isFan = container.dataset.wires === 'fan' && !isStacked;
      svg.replaceChildren();
      rects.slice(1).forEach((rect, i) => {
        const { d, ends } = wirePath(isFan ? rects[0] : rects[i], rect);
        add('path', { d, class: 'wire' });
        add('path', { d, class: 'wire-packet', pathLength: 100, style: `--i:${i}` });
        ends.forEach(([cx, cy]) => add('circle', { cx, cy, r: 5, class: 'wire-port' }));
      });
    };
    new ResizeObserver(render).observe(container);
    document.fonts.ready.then(render);
  }

  /** The eyes of the logo follow the pointer. */
  function initBrandEyes() {
    const marks = [...document.querySelectorAll('.brand-mark')];
    window.addEventListener('pointermove', ({ clientX, clientY }) => {
      marks.forEach((mark) => {
        const box = mark.getBoundingClientRect();
        const dx = clientX - (box.left + box.width / 2);
        const dy = clientY - (box.top + box.height / 2);
        const distance = Math.hypot(dx, dy) || 1;
        const strength = Math.min(1, distance / 120);
        mark.style.setProperty('--look-x', `${((dx / distance) * 2.4 * strength).toFixed(2)}px`);
        mark.style.setProperty('--look-y', `${((dy / distance) * 1.7 * strength).toFixed(2)}px`);
      });
    }, { passive: true });
  }

  initNav();
  initBrandEyes();
  initInView();
  document.querySelectorAll('[data-wires]').forEach(initWires);
})();
