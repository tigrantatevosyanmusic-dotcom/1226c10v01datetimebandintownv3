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

  // Always refresh the CSS, even if an older version already exists.
  let style = document.getElementById('tour-show-year-style');

  if (!style) {
    style = document.createElement('style');
    style.id = 'tour-show-year-style';
    document.head.appendChild(style);
  }

  style.textContent = `
    .sqs-tourdates__date[data-show-year]::before {
      content: attr(data-show-year) " ";
    }

    .tourdates-load-more-wrap {
      display: flex;
      justify-content: center;
      width: 100%;
      margin: 5px 0 24px !important;
    }

    .tourdates-load-more {
      display: inline-block !important;
      width: auto !important;
      min-width: 0 !important;
      height: auto !important;
      padding: 7.65px 18.36px !important;
      margin: 0 !important;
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
  `;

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

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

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

    const dateElement = row.querySelector(dateSelector);
    if (dateElement) dateElement.dataset.tourDatetime = event.datetime;

    const dateLabel = row.querySelector('.sqs-tourdates__date');
    if (dateLabel) {
      dateLabel.textContent = format({ month: 'short', day: 'numeric' });
    }

    const weekday = row.querySelector('.sqs-tourdates__weekday');
    if (weekday) {
      weekday.textContent = format({ weekday: 'short' });
    }

    const title = event.title || venue.name || 'Show';
    const time = format({ hour: 'numeric', minute: '2-digit' });

    // Corrected selector: use the same venue-link class throughout.
    const venueLink = row.querySelector('a.sqs-tourdates__venue-link');

    if (venueLink) {
      venueLink.href = eventUrl.href;
    }

    const venueName = row.querySelector('.sqs-tourdates__venue-name');

    if (venueName) {
      venueName.textContent = `${title} @ ${time}`;
    }

    const location = row.querySelector('a.sqs-tourdates__venue-link');

    if (location) {
      location.href = eventUrl.href;
      location.textContent = [venue.city, venue.country].filter(Boolean).join(', ');
    }

    const actions = row.querySelector('.sqs-tourdates__actions');

    if (actions) {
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
    }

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

      const index = rows.findIndex(row => getRowTime(row) > time);
      const row = buildRow(template, event);

      list.insertBefore(row, index === -1 ? null : rows[index]);

      rows.splice(index === -1 ? rows.length : index, 0, row);
      knownIds.add(String(event.id));
      added++;
    }

    return added;
  }

  // Show 10 newest concerts first; reveal 10 more with each click.
  function updatePagination(list) {
    const rows = [...list.querySelectorAll(rowSelector)];

    // Sort newest first.
    rows.sort((a, b) => getRowTime(b) - getRowTime(a));

    // Reorder only if necessary, avoiding unnecessary DOM mutations.
    const currentRows = [...list.querySelectorAll(rowSelector)];

    const orderChanged = rows.some((row, index) => row !== currentRows[index]);

    if (orderChanged) {
      rows.forEach(row => list.appendChild(row));
    }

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
      button.className = 'tourdates-load-more';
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

    // Explicitly show or hide each row using inline display.
    rows.forEach((row, index) => {
      row.style.display = index >= state.visibleCount ? 'none' : '';
    });

    // Show the button only when there are more concerts to reveal.
    const hasMore = rows.length > state.visibleCount;

    state.wrapper.style.display = hasMore ? 'flex' : 'none';
  }

  async function initialize(list, settings, appId) {
    const originalCount = list.querySelectorAll(rowSelector).length;
    const artist = String(settings.artistId || '').trim();

    const isTigran = /^(tigran tatevosyan|(?:id_)?15539998)$/i.test(artist);

    const archiveCount = isTigran
      ? addEvents(list, settings, archive)
      : 0;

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

    updatePagination(list);

    const total = list.querySelectorAll(rowSelector).length;

    console.info(
      `[Shows] Original ${originalCount}, archive ${archiveCount}, ` +
      `API ${apiCount}, total ${total}.`
    );
  }

  function refresh() {
    document.querySelectorAll(blockSelector).forEach(block => {
      const list = block.querySelector('.sqs-tourdates');

      // Do not require a button inside a concert row.
      // Initialize as soon as the list contains at least one concert.
      if (!list || !list.querySelector(rowSelector)) return;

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

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
