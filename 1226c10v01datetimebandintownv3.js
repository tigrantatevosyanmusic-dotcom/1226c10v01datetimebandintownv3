
(() => {
  const archive = [
    ['105306304', '2024-06-29T18:00:00', 'JazzBaltica 2024', 'Timmendorfer Strand', 'Germany'],
    ['105322874', '2024-09-14T20:00:00', 'Sendesaal Bremen, Season Opening', 'Bremen', 'Germany'],
    ['105600572', '2024-10-28T19:00:00', 'Cafe Hahn', 'Coblenz', 'Germany'],
    ['105322877', '2024-11-30T20:00:00', 'Sendesaal Bremen', 'Bremen', 'Germany'],
    ['106175612', '2024-12-22T21:00:00', 'Zig Zag Jazz Club', 'Berlin', 'Germany'],
    ['106175652', '2025-01-18T19:00:00', 'Festival Jazz a la Calle', 'Mercedes', 'Uruguay'],
    ['106410284', '2025-04-05T20:00:00', 'Piano di Primo al Primo Piano', 'Allschwil', 'Switzerland'],
    ['106825626', '2025-07-19T20:00:00', 'JazzHall SummerFestival 2025', 'Hamburg', 'Germany'],
    ['107455212', '2025-10-18T20:00:00', 'Kursaal Gastronomie', 'Stuttgart', 'Germany'],
    ['107205994', '2025-10-19T19:00:00', 'Cultural Association Zehntscheuer e. V.', 'Rottenburg am Neckar', 'Germany']
  ].map(([id, datetime, name, city, country]) => ({
    id,
    datetime,
    venue: { name, city, country },
    url: `https://www.bandsintown.com/e/${id}`,
    offers: []
  }));

  const blockSelector = '.sqs-block-tourdates[data-block-json]';
  const rowSelector = '.sqs-tourdates__item';
  const buttonSelector = 'a.sqs-tourdates__button';
  const dateSelector = '[data-tour-datetime]';

  const initialized = new WeakSet();
  const requests = new Map();
  const paginationStates = new WeakMap();
  const pageSize = 10;

  if (!document.getElementById('tour-show-year-style')) {
    const style = document.createElement('style');
    style.id = 'tour-show-year-style';
    style.textContent = `
      .sqs-tourdates__date[data-show-year]::before {
        content: attr(data-show-year) " ";
      }

      .sqs-tourdates__item[hidden] {
        display: none !important;
      }

      .tourdates-load-more-wrap {
        display: flex !important;
        justify-content: center !important;
        align-items: center !important;
        width: 100% !important;
        box-sizing: border-box !important;
        padding: 0 !important;
        margin: 5px 0 24px !important;
        position: relative !important;
        left: 0 !important;
      }

      .tourdates-load-more-wrap[hidden] {
        display: none !important;
      }

      .tourdates-load-more {
        display: inline-block !important;
        width: auto !important;
        min-width: 0 !important;
        height: auto !important;
        padding: 6.885px 16.524px !important;
        margin: 0 auto !important;

        background: #525252 !important;
        color: #FFFFFF !important;
        border: 2px solid #525252 !important;
        border-radius: 2px !important;
        box-shadow: none !important;

        font-family: Helvetica, Arial, sans-serif !important;
        font-size: 15px !important;
        font-weight: normal !important;
        line-height: 1.4 !important;

        text-transform: none !important;
        letter-spacing: normal !important;

        cursor: pointer;
        transition: background 0.2s ease, color 0.2s ease;
      }

      .tourdates-load-more:hover {
        background: #3F3F3F !important;
        color: #FFFFFF !important;
        border-color: #3F3F3F !important;
      }

      .sqs-tourdates.tourdates-all-shown {
        padding-bottom: 40px !important;
      }

      /* Mobile event text and action-button layout */
      @media screen and (max-width: 395px) {
        .sqs-tourdates__item {
          position: relative !important;
        }

        .sqs-tourdates__actions {
          position: absolute !important;
          right: 3px !important;
          left: auto !important;
        }

        .sqs-tourdates__actions a {
          left: 0 !important;
        }

        .sqs-tourdates__venuelocation {
  box-sizing: border-box !important;
  padding-right: 120px !important;
}

.sqs-tourdates__venue {
  max-width: 160px !important;
  box-sizing: border-box !important;
}
      }
    `;
    document.head.appendChild(style);
  }

  function webUrl(value) {
    if (!value) return null;

    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) ? url : null;
    } catch {
      return null;
    }
  }

  function getAppId(list) {
    for (const link of list.querySelectorAll(buttonSelector)) {
      const url = webUrl(link.href);
      if (!url || !/(^|\.)bandsintown\.com$/i.test(url.hostname)) continue;

      const appId = url.searchParams.get('app_id');
      if (appId) return appId;
    }

    return '';
  }

  function getRowId(row) {
    if (row.dataset.showId) return row.dataset.showId;

    const link = row.querySelector('a.sqs-tourdates__venue-link[href]');
    return link?.pathname.match(/\/(?:e|z)\/(\d+)/)?.[1] || '';
  }

  function getRowTime(row) {
    return Date.parse(row.querySelector(dateSelector)?.dataset.tourDatetime);
  }

  function updateRow(row) {
    const datetime = row.querySelector(dateSelector)?.dataset.tourDatetime;
    const time = Date.parse(datetime);
    if (!Number.isFinite(time)) return;

    const date = row.querySelector('.sqs-tourdates__date');
    if (date) date.dataset.showYear = datetime.slice(0, 4);

    const buttons = [...row.querySelectorAll(buttonSelector)];
    const hasTickets = buttons.some(btn => btn.textContent.trim() === 'Tickets');

    for (const btn of buttons) {
      const label = btn.textContent.trim();
      if (label !== 'RSVP' && !btn.classList.contains('notify-me')) continue;

      if (time < Date.now()) {
        const venueLink = row.querySelector('a.sqs-tourdates__venue-link[href]');
        const url = webUrl(venueLink?.href);
        if (!url) continue;

        url.searchParams.set('trigger', 'rate');
        btn.href = url.href;
        btn.target = '_blank';
        btn.relList.add('noopener');
        btn.classList.remove('notify-me');
        btn.classList.add('was-there');
        btn.textContent = 'I Was There';
      } else {
        const nextLabel = hasTickets ? 'RSVP' : 'Notify Me';
        if (label !== nextLabel) btn.textContent = nextLabel;
        btn.classList.toggle('notify-me', !hasTickets);
      }
    }
  }

  async function fetchEvents(artist, appId) {
    const url = new URL(
      `https://rest.bandsintown.com/artists/${encodeURIComponent(artist)}/events/`
    );
    url.searchParams.set('app_id', appId);
    url.searchParams.set('date', 'all');

    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const events = await response.json();
    if (!Array.isArray(events)) {
      throw new Error('Bandsintown не вернул список концертов.');
    }

    return events;
  }

  function buildRow(template, event) {
    const row = template.cloneNode(true);
    const date = new Date(event.datetime);
    const format = options => date.toLocaleString('en-US', options);
    const venue = event.venue || {};
    const eventUrl = webUrl(event.url) ||
      new URL(`https://www.bandsintown.com/e/${encodeURIComponent(event.id)}`);

    row.dataset.showId = String(event.id);
    row.querySelector(dateSelector).dataset.tourDatetime = event.datetime;
    row.querySelector('.sqs-tourdates__date').textContent =
      format({ month: 'short', day: 'numeric' });
    row.querySelector('.sqs-tourdates__weekday').textContent =
      format({ weekday: 'short' });

    const title = event.title || venue.name || 'Show';
    const time = format({ hour: 'numeric', minute: '2-digit' });

    row.querySelector('a.sqs-tourdates__venueLink').href = eventUrl.href;
    row.querySelector('.sqs-tourdates__venue-name').textContent = `${title} @ ${time}`;

    const location = row.querySelector('a.sqs-tourdates__venue-link');
    location.href = eventUrl.href;
    location.textContent = [venue.city, venue.country].filter(Boolean).join(', ');

    const actions = row.querySelector('.sqs-tourdates__actions');
    actions.replaceChildren();

    function addButton(label, href) {
      const button = document.createElement('a');
      button.className =
        'sqs-editable-button sqs-button-element--primary sqs-tourdates__button';
      button.href = href;
      button.textContent = label;
      actions.appendChild(button);
    }

    const ticket = (event.offers || []).find(offer =>
      /ticket/i.test(offer.type || '') && webUrl(offer.url)
    );

    if (ticket) addButton('Tickets', ticket.url);
    addButton('RSVP', eventUrl.href);
    updateRow(row);

    return row;
  }

  function addEvents(list, settings, events) {
    const rows = [...list.querySelectorAll(rowSelector)];
    const template = rows[0];
    if (!template) return 0;

    const knownIds = new Set(rows.map(getRowId).filter(Boolean));
    const start = new Date(settings.startDate);
    const end = new Date(settings.endDate);
    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);

    let added = 0;

    for (const event of events) {
      if (!event?.id || knownIds.has(String(event.id))) continue;

      const time = Date.parse(event.datetime);
      if (!Number.isFinite(time)) continue;

      if (settings.timeframe === 'dateRange') {
        if (time < start.getTime() || time > end.getTime()) continue;
      } else if (time < Date.now()) {
        continue;
      }

      // Keep chronological order: oldest first, newest last.
      const index = rows.findIndex(row => getRowTime(row) > time);
      const row = buildRow(template, event);

      list.insertBefore(row, index === -1 ? null : rows[index]);
      rows.splice(index === -1 ? rows.length : index, 0, row);
      knownIds.add(String(event.id));
      added++;
    }

    return added;
  }

  // Keep the original order (oldest to newest).
  // Show the newest 10 at the bottom of the list.
  // Show More reveals progressively older events.
  function updatePagination(list) {
    const rows = [...list.querySelectorAll(rowSelector)];

    if (!paginationStates.has(list)) {
      paginationStates.set(list, {
        visibleCount: pageSize,
        wrapper: null,
        button: null
      });
    }

    const state = paginationStates.get(list);

    if (!state.wrapper) {
      const wrapper = document.createElement('div');
      wrapper.className = 'tourdates-load-more-wrap';

      const button = document.createElement('button');
      button.type = 'button';
      button.className =
        'sqs-editable-button sqs-button-element--primary tourdates-load-more';
      button.textContent = 'Show More';

      button.addEventListener('click', () => {
        state.visibleCount += pageSize;
        updatePagination(list);
      });

      wrapper.appendChild(button);
      list.insertAdjacentElement('afterend', wrapper);

      state.wrapper = wrapper;
      state.button = button;
    }

    // Hide the oldest rows at the beginning.
    // Keep the newest visibleCount rows at the end.
    const firstVisibleIndex = Math.max(0, rows.length - state.visibleCount);

    rows.forEach((row, index) => {
      row.hidden = index < firstVisibleIndex;
    });

    const allShown = rows.length <= state.visibleCount;
    state.wrapper.hidden = allShown;
    list.classList.toggle('tourdates-all-shown', allShown);
  }

  async function initialize(list, settings, appId) {
    const originalCount = list.querySelectorAll(rowSelector).length;
    const artist = String(settings.artistId || '').trim();
    const isTigran = /^(tigran tatevosyan|(?:id_)?15539998)$/i.test(artist);

    const archiveCount = isTigran ? addEvents(list, settings, archive) : 0;

    // Apply pagination to the initial rows and archive.
    updatePagination(list);

    let apiCount = 0;

    if (artist && appId) {
      try {
        const key = JSON.stringify([artist, appId]);
        if (!requests.has(key)) {
          requests.set(key, fetchEvents(artist, appId));
        }

        const events = await requests.get(key);
        if (!list.isConnected) return;

        apiCount = addEvents(list, settings, events);
      } catch (error) {
        console.warn(`[Shows] Could not load API data: ${error.message}`);
      }
    }

    // Re-sort and update pagination after API events arrive.
    updatePagination(list);

    const total = list.querySelectorAll(rowSelector).length;
    console.info(
      `[Shows] Original ${originalCount}, archive ${archiveCount}, ` +
      `API ${apiCount}, total ${total}.`
    );
  }

  const originalBlockLayoutStyles = new WeakMap();

  function fixBandsintownBlockLayout() {
    const block = document.querySelector(
      '.fe-block-yui_3_17_2_1_1710810157055_27746'
    );

    if (!block) return;

    // Save the block's original inline styles once, so other devices
    // retain their exact previous styling when the correction is inactive.
    if (!originalBlockLayoutStyles.has(block)) {
      originalBlockLayoutStyles.set(block, {
        gridColumn: [block.style.getPropertyValue('grid-column'), block.style.getPropertyPriority('grid-column')],
        width: [block.style.getPropertyValue('width'), block.style.getPropertyPriority('width')],
        justifySelf: [block.style.getPropertyValue('justify-self'), block.style.getPropertyPriority('justify-self')]
      });
    }

    // Apply the correction only to the affected portrait phone widths:
    // Galaxy A55 (360px) and iPhone SE (375px).
    const shouldFix = window.matchMedia(
      '(max-width: 390px) and (orientation: portrait)'
    ).matches;

    if (shouldFix) {
      block.style.setProperty('grid-column', '1 / -1', 'important');
      block.style.setProperty('width', 'calc(100% - 45px)', 'important');
      block.style.setProperty('justify-self', 'center', 'important');
    } else {
      // Restore the exact original inline values outside the target range.
      const original = originalBlockLayoutStyles.get(block);
      for (const [property, saved] of [
        ['grid-column', original.gridColumn],
        ['width', original.width],
        ['justify-self', original.justifySelf]
      ]) {
        if (saved[0]) {
          block.style.setProperty(property, saved[0], saved[1]);
        } else {
          block.style.removeProperty(property);
        }
      }
    }
  }

  function refresh() {
    fixBandsintownBlockLayout();
    document.querySelectorAll(blockSelector).forEach(block => {
      const list = block.querySelector('.sqs-tourdates');
      if (!list?.querySelector(`${rowSelector} ${buttonSelector}`)) return;

      if (!initialized.has(list)) {
        const appId = getAppId(list);
        const settings = JSON.parse(block.dataset.blockJson);
        initialized.add(list);
        initialize(list, settings, appId);
      }

      list.querySelectorAll(rowSelector).forEach(updateRow);

      if (paginationStates.has(list)) {
        updatePagination(list);
      }
    });
  }

  function start() {
    refresh();
    window.addEventListener('resize', fixBandsintownBlockLayout, { passive: true });
    window.addEventListener('orientationchange', fixBandsintownBlockLayout, { passive: true });

    let scheduled = false;
    const observer = new MutationObserver(records => {
      if (scheduled) return;

      const hasNewContent = records.some(record =>
        [...record.addedNodes].some(node =>
          node.nodeType === 1 &&
          (node.closest(rowSelector) || node.querySelector(rowSelector))
        )
      );

      if (!hasNewContent) return;
      scheduled = true;

      requestAnimationFrame(() => {
        scheduled = false;
        refresh();
      });
    });

    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
