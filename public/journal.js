(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const today = getLocalDate();
  let selectedMonth = today.slice(0, 7);
  let selectedWishlistFilter = 'all';
  let entries = { weights: [], memories: [], wishlist: [], meals: [] };
  let editingMemoryId = null;
  let editingMealId = null;
  let editingWishlistId = null;
  let selectedMealChartDate = null;

  function getLocalDate(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function escapeHtml(value) {
    const element = document.createElement('span');
    element.textContent = String(value ?? '');
    return element.innerHTML.replaceAll('"', '&quot;').replaceAll("'", '&#39;');
  }

  function formatDate(value, options = { day: 'numeric', month: 'short' }) {
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('vi-VN', options);
  }

  function formatWeight(value) {
    return new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(value);
  }

  function formatCalories(value) {
    return new Intl.NumberFormat('vi-VN').format(value);
  }

  function getLocalTime(date = new Date()) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }

  function monthDate(month) {
    const [year, monthNumber] = month.split('-').map(Number);
    return new Date(year, monthNumber - 1, 1);
  }

  function dateForSelectedMonth() {
    return today.startsWith(selectedMonth) ? today : `${selectedMonth}-01`;
  }

  function announce(message, type = 'success') {
    window.globalUtils?.guToast?.(message, type);
  }

  async function request(url, method = 'GET', body) {
    const options = { method, headers: {} };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url, options);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Yêu cầu thất bại (HTTP ${response.status})`);
    return result;
  }

  function setMonthLabel() {
    const month = monthDate(selectedMonth);
    $('journal-month-label').textContent = month.toLocaleDateString('vi-VN', {
      month: 'long',
      year: 'numeric'
    });
    $('journal-month').value = selectedMonth;
  }

  async function loadEntries() {
    setMonthLabel();
    try {
      entries = await request(`/api/journal?month=${encodeURIComponent(selectedMonth)}`);
      renderWeights();
      renderMemories();
      renderMeals();
      renderWishlist();
    } catch (error) {
      console.error('[journal] Cannot load entries:', error);
      announce(error.message || 'Không thể tải nhật ký', 'error');
    }
  }

  function renderWeightChart(weights) {
    const wrap = $('weight-chart-wrap');
    const svg = $('weight-chart');
    const empty = $('weight-chart-empty');
    svg.replaceChildren();
    wrap.classList.toggle('has-data', weights.length > 0);
    empty.textContent = 'Ghi lại cân nặng để xem biểu đồ theo ngày trong tháng.';
    svg.setAttribute('aria-label', `Biểu đồ cân nặng tháng ${selectedMonth}`);
    if (!weights.length) return;

    const width = 560;
    const height = 176;
    const inset = { top: 12, right: 18, bottom: 30, left: 52 };
    const orderedWeights = [...weights].sort((a, b) => a.date.localeCompare(b.date));
    const values = orderedWeights.map(item => Number(item.weight));
    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    const padding = Math.max((maximum - minimum) * .2, .5);
    const chartMinimum = minimum - padding;
    const chartMaximum = maximum + padding;
    const plotWidth = width - inset.left - inset.right;
    const plotHeight = height - inset.top - inset.bottom;
    const [, monthNumber] = selectedMonth.split('-').map(Number);
    const daysInMonth = new Date(
      Number(selectedMonth.slice(0, 4)),
      monthNumber,
      0
    ).getDate();
    const points = orderedWeights.map(item => {
      const value = Number(item.weight);
      const day = Number(item.date.slice(-2));
      return {
        item,
        value,
        x: inset.left + (day - 1) / Math.max(daysInMonth - 1, 1) * plotWidth,
        y: inset.top + (chartMaximum - value) / (chartMaximum - chartMinimum) * plotHeight
      };
    });

    const createSvgElement = (name, attributes = {}) => {
      const element = document.createElementNS('http://www.w3.org/2000/svg', name);
      Object.entries(attributes).forEach(([key, value]) => {
        element.setAttribute(key, String(value));
      });
      return element;
    };

    for (let index = 0; index <= 2; index += 1) {
      const value = chartMaximum - (chartMaximum - chartMinimum) * index / 2;
      const y = inset.top + plotHeight * index / 2;
      svg.append(
        createSvgElement('line', {
          x1: inset.left,
          x2: width - inset.right,
          y1: y,
          y2: y,
          stroke: 'var(--border)',
          'stroke-dasharray': '3 5'
        })
      );
      const label = createSvgElement('text', {
        x: inset.left - 9,
        y: y + 4,
        fill: 'var(--text-3)',
        'font-size': 11,
        'text-anchor': 'end'
      });
      label.textContent = formatWeight(value);
      svg.append(label);
    }

    const dateTicks = [...new Set([1, Math.ceil(daysInMonth / 2), daysInMonth])];
    dateTicks.forEach((day, index) => {
      const x = inset.left + (day - 1) / Math.max(daysInMonth - 1, 1) * plotWidth;
      const label = createSvgElement('text', {
        x,
        y: height - 5,
        fill: 'var(--text-3)',
        'font-size': 11,
        'text-anchor': index === 0 ? 'start' : index === dateTicks.length - 1 ? 'end' : 'middle'
      });
      label.textContent = String(day);
      svg.append(label);
    });

    const first = points[0];
    const last = points[points.length - 1];
    const baseline = height - inset.bottom;
    const area = createSvgElement('path', {
      d: `M ${first.x} ${baseline} L ${points.map(point => `${point.x} ${point.y}`).join(' L ')} L ${last.x} ${baseline} Z`,
      fill: 'var(--accent)',
      'fill-opacity': '.1'
    });
    svg.append(area);

    if (points.length > 1) {
      svg.append(
        createSvgElement('polyline', {
          points: points.map(point => `${point.x},${point.y}`).join(' '),
          fill: 'none',
          stroke: 'var(--accent)',
          'stroke-width': 3,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        })
      );
    }

    points.forEach((point, index) => {
      const circle = createSvgElement('circle', {
        cx: point.x,
        cy: point.y,
        r: index === points.length - 1 ? 5 : 3.2,
        fill: 'var(--surface)',
        stroke: 'var(--accent)',
        'stroke-width': index === points.length - 1 ? 3 : 2
      });
      const title = createSvgElement('title');
      title.textContent = `${formatDate(point.item.date, { day: 'numeric', month: 'long', year: 'numeric' })}: ${formatWeight(point.value)} kg`;
      circle.append(title);
      svg.append(circle);
    });
  }

  function renderWeights() {
    const weights = entries.weights;
    const latest = weights[weights.length - 1];
    $('weight-latest').textContent = latest ? formatWeight(latest.weight) : '—';
    $('weight-count').textContent = weights.length
      ? `${weights.length} lần ghi cân trong tháng`
      : 'Chưa có lần cân nào trong tháng';

    if (weights.length > 1) {
      const change = Number(latest.weight) - Number(weights[0].weight);
      const sign = change > 0 ? '+' : '';
      $('weight-delta').textContent = `${sign}${formatWeight(change)} kg từ đầu tháng`;
    } else {
      $('weight-delta').textContent = weights.length ? 'Cần thêm lần cân để so sánh' : '—';
    }
    renderWeightChart(weights);

    $('weight-list-count').textContent = String(weights.length);
    const list = $('weight-list');
    if (!weights.length) {
      list.innerHTML = '<div class="journal-empty-state">Chưa có dữ liệu cân nặng trong tháng này.</div>';
      return;
    }

    list.innerHTML = [...weights].reverse().map(item => `
      <article class="weight-row">
        <div class="weight-row-date">
          <span class="weight-row-mark" aria-hidden="true">◉</span>
          <div class="weight-row-copy">
            <strong>${escapeHtml(formatDate(item.date, { weekday: 'short', day: 'numeric', month: 'long' }))}</strong>
            ${item.content ? `<small>${escapeHtml(item.content)}</small>` : ''}
          </div>
        </div>
        <div class="weight-row-date">
          <strong class="weight-row-value">${escapeHtml(formatWeight(item.weight))} kg</strong>
          <div class="journal-item-actions">
            <button type="button" class="journal-text-action" data-edit-weight="${escapeHtml(item.id)}">Sửa</button>
            <button type="button" class="journal-text-action danger" data-delete-entry="${escapeHtml(item.id)}" aria-label="Xóa lần cân ngày ${escapeHtml(item.date)}">Xóa</button>
          </div>
        </div>
      </article>
    `).join('');
  }

    function renderMealChart(meals) {
      const wrap = $('meal-chart-wrap');
      const svg = $('meal-chart');
      const empty = $('meal-chart-empty');
      const details = $('meal-chart-details');
      svg.replaceChildren();
      details.hidden = true;
      wrap.classList.toggle('has-data', meals.length > 0);
      empty.textContent = 'Ghi lại bữa ăn để xem lượng calo theo ngày.';
      svg.setAttribute('aria-label', `Biểu đồ calo tháng ${selectedMonth}`);
      if (!meals.length) {
        selectedMealChartDate = null;
        return;
      }

      const width = 720;
      const height = 210;
      const inset = { top: 16, right: 16, bottom: 30, left: 48 };
      const totals = new Map();
      meals.forEach(meal => {
        totals.set(meal.date, (totals.get(meal.date) || 0) + Number(meal.calories || 0));
      });
      const maximum = Math.max(...totals.values(), 100);
      const chartMaximum = Math.ceil(maximum / 100) * 100;
      const plotWidth = width - inset.left - inset.right;
      const plotHeight = height - inset.top - inset.bottom;
      const [, monthNumber] = selectedMonth.split('-').map(Number);
      const daysInMonth = new Date(Number(selectedMonth.slice(0, 4)), monthNumber, 0).getDate();
      const slotWidth = plotWidth / daysInMonth;
      const createSvgElement = (name, attributes = {}) => {
        const element = document.createElementNS('http://www.w3.org/2000/svg', name);
        Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
        return element;
      };
      const showDayDetails = (date, dayMeals, value) => {
        selectedMealChartDate = date;
        $('meal-chart-details-date').textContent = formatDate(date, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric'
        });
        $('meal-chart-details-calories').textContent = formatCalories(value);
        $('meal-chart-details-count').textContent = `${dayMeals.length} bữa`;

        const list = $('meal-chart-details-list');
        list.replaceChildren();
        [...dayMeals].sort((a, b) => a.mealTime.localeCompare(b.mealTime)).forEach(meal => {
          const item = document.createElement('li');
          const description = document.createElement('span');
          description.textContent = `${meal.mealTime || '--:--'} · ${meal.title}`;
          const calories = document.createElement('strong');
          calories.textContent = `${formatCalories(Number(meal.calories || 0))} kcal`;
          item.append(description, calories);
          list.append(item);
        });
        details.hidden = false;
        svg.querySelectorAll('.meal-chart-bar').forEach(bar => {
          bar.setAttribute('aria-pressed', String(bar.getAttribute('data-date') === date));
        });
      };

      for (let index = 0; index <= 2; index += 1) {
        const value = chartMaximum * (1 - index / 2);
        const y = inset.top + plotHeight * index / 2;
        svg.append(createSvgElement('line', {
          x1: inset.left,
          x2: width - inset.right,
          y1: y,
          y2: y,
          stroke: 'var(--border)',
          'stroke-dasharray': '3 5'
        }));
        const label = createSvgElement('text', {
          x: inset.left - 8,
          y: y + 4,
          fill: 'var(--text-3)',
          'font-size': 10,
          'text-anchor': 'end'
        });
        label.textContent = formatCalories(Math.round(value));
        svg.append(label);
      }

      totals.forEach((value, date) => {
        const day = Number(date.slice(-2));
        const barHeight = value / chartMaximum * plotHeight;
        const x = inset.left + (day - 1) * slotWidth;
        const group = createSvgElement('g', {
          class: 'meal-chart-bar',
          role: 'button',
          tabindex: 0,
          'aria-pressed': 'false',
          'aria-label': `${formatDate(date, { day: 'numeric', month: 'long' })}: ${formatCalories(value)} kcal`,
          'data-date': date
        });
        const hitArea = createSvgElement('rect', {
          class: 'meal-chart-bar-hit',
          x,
          y: inset.top,
          width: slotWidth,
          height: plotHeight,
          fill: 'transparent',
          'pointer-events': 'all'
        });
        const bar = createSvgElement('rect', {
          class: 'meal-chart-bar-visible',
          x: x + slotWidth * .19,
          y: inset.top + plotHeight - barHeight,
          width: Math.max(3, slotWidth * .62),
          height: Math.max(barHeight, 1),
          rx: 3,
          fill: 'var(--accent)',
          opacity: '.88'
        });
        const title = createSvgElement('title');
        title.textContent = `${formatDate(date, { day: 'numeric', month: 'long' })}: ${formatCalories(value)} kcal`;
        group.append(hitArea, bar, title);
        const activate = () => showDayDetails(
          date,
          meals.filter(meal => meal.date === date),
          value
        );
        group.addEventListener('click', activate);
        group.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            activate();
          }
        });
        svg.append(group);
      });

      const ticks = [...new Set([1, Math.ceil(daysInMonth / 2), daysInMonth])];
      ticks.forEach((day, index) => {
        const label = createSvgElement('text', {
          x: inset.left + (day - .5) * slotWidth,
          y: height - 6,
          fill: 'var(--text-3)',
          'font-size': 10,
          'text-anchor': index === 0 ? 'start' : index === ticks.length - 1 ? 'end' : 'middle'
        });
        label.textContent = String(day);
        svg.append(label);
      });

      if (selectedMealChartDate && totals.has(selectedMealChartDate)) {
        showDayDetails(
          selectedMealChartDate,
          meals.filter(meal => meal.date === selectedMealChartDate),
          totals.get(selectedMealChartDate)
        );
      } else {
        selectedMealChartDate = null;
      }
    }

    function renderMeals() {
      const meals = entries.meals;
      const totalCalories = meals.reduce((total, meal) => total + Number(meal.calories || 0), 0);
      $('meal-total-calories').textContent = formatCalories(totalCalories);
      $('meal-total-count').textContent = `${meals.length} bữa ăn`;
      $('meal-list-count').textContent = String(meals.length);
      renderMealChart(meals);

      const list = $('meal-list');
      if (!meals.length) {
        list.innerHTML = '<div class="journal-empty-state">Chưa có bữa ăn nào trong tháng này.</div>';
        return;
      }
      const groupedMeals = [...meals]
        .sort((a, b) => b.date.localeCompare(a.date) || b.mealTime.localeCompare(a.mealTime))
        .reduce((groups, meal) => {
          const dayMeals = groups.get(meal.date) || [];
          dayMeals.push(meal);
          groups.set(meal.date, dayMeals);
          return groups;
        }, new Map());

      list.innerHTML = [...groupedMeals.entries()].map(([date, dayMeals]) => {
        const dayCalories = dayMeals.reduce((total, meal) => total + Number(meal.calories || 0), 0);
        const dayLabel = formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' });
        return `
          <section class="meal-day-group" aria-label="Bữa ăn ${escapeHtml(dayLabel)}">
            <header class="meal-day-heading">
              <h3>${escapeHtml(dayLabel)}</h3>
              <span>${dayMeals.length} bữa · ${formatCalories(dayCalories)} kcal</span>
            </header>
            <div class="meal-day-items">
              ${dayMeals.map(item => `
                <article class="meal-item">
                  <div class="meal-item-top">
                    <div class="meal-time-label"><span aria-hidden="true">◷</span>${escapeHtml(item.mealTime)}</div>
                    <div class="journal-item-actions">
                      <button type="button" class="journal-text-action" data-edit-meal="${escapeHtml(item.id)}">Sửa</button>
                      <button type="button" class="journal-text-action danger" data-delete-entry="${escapeHtml(item.id)}" aria-label="Xóa bữa ăn ${escapeHtml(item.title)}">Xóa</button>
                    </div>
                  </div>
                  <div class="meal-item-content">
                    <span class="meal-item-mark" aria-hidden="true">◒</span>
                    <div class="meal-item-copy">
                      <h3>${escapeHtml(item.title)}</h3>
                      ${item.content ? `<p>${escapeHtml(item.content)}</p>` : ''}
                      ${item.calorieReason ? `<small class="meal-item-reason">AI: ${escapeHtml(item.calorieReason)}</small>` : ''}
                    </div>
                    <strong class="meal-item-calories">${escapeHtml(formatCalories(item.calories))}<small>kcal</small></strong>
                  </div>
                </article>
              `).join('')}
            </div>
          </section>
        `;
      }).join('');
    }

  function getJournalAIContext() {
    const mealLines = entries.meals.map(meal =>
      `- ${meal.date} ${meal.mealTime}: ${meal.title}, ${formatCalories(meal.calories)} kcal${meal.content ? `; khẩu phần: ${meal.content}` : ''}`
    );
    const weightLines = entries.weights.map(entry =>
      `- ${entry.date}: ${formatWeight(entry.weight)} kg${entry.content ? `; ${entry.content}` : ''}`
    );
    return [
      `Tháng đang xem: ${selectedMonth}`,
      `Tổng calo các bữa đã ghi: ${formatCalories(entries.meals.reduce((total, meal) => total + Number(meal.calories || 0), 0))} kcal.`,
      'Nhật ký bữa ăn:',
      mealLines.length ? mealLines.join('\n') : '(Chưa ghi bữa ăn trong tháng này.)',
      'Nhật ký cân nặng:',
      weightLines.length ? weightLines.join('\n') : '(Chưa ghi cân nặng trong tháng này.)'
    ].join('\n');
  }

  function renderMemories() {
    const list = $('memory-list');
    $('memory-list-count').textContent = String(entries.memories.length);
    if (!entries.memories.length) {
      list.innerHTML = '<div class="journal-empty-state">Tháng này vẫn còn chỗ cho những điều đáng nhớ.</div>';
      return;
    }

    list.innerHTML = entries.memories.map(item => `
      <article class="memory-item">
        <div class="memory-item-top">
          <span class="memory-date">${escapeHtml(formatDate(item.date, { weekday: 'long', day: 'numeric', month: 'long' }))}</span>
          <div class="journal-item-actions">
            <button type="button" class="journal-text-action" data-edit-memory="${escapeHtml(item.id)}">Sửa</button>
            <button type="button" class="journal-text-action danger" data-delete-entry="${escapeHtml(item.id)}">Xóa</button>
          </div>
        </div>
        <h3>${escapeHtml(item.title)}</h3>
        ${item.content ? `<p>${escapeHtml(item.content)}</p>` : ''}
      </article>
    `).join('');
  }

  const wishlistStatusLabels = {
    want: 'Đang muốn',
    'in-progress': 'Đang thực hiện',
    done: 'Đã hoàn thành'
  };

  function renderWishlist() {
    const filtered = selectedWishlistFilter === 'all'
      ? entries.wishlist
      : entries.wishlist.filter(item => item.status === selectedWishlistFilter);
    $('wishlist-list-count').textContent = String(entries.wishlist.length);
    const list = $('wishlist-list');
    if (!filtered.length) {
      list.innerHTML = `<div class="journal-card journal-empty-state">${entries.wishlist.length
        ? 'Không có mục nào trong nhóm này.'
        : 'Thêm điều bạn muốn trải nghiệm, học hỏi hoặc sở hữu.'}</div>`;
      return;
    }

    list.innerHTML = filtered.map(item => `
      <article class="wishlist-item ${item.status === 'done' ? 'is-done' : ''}">
        <div class="wishlist-item-top">
          ${item.category ? `<span class="wishlist-category">${escapeHtml(item.category)}</span>` : '<span></span>'}
          <select class="wishlist-status" data-wishlist-status="${escapeHtml(item.id)}" aria-label="Trạng thái ${escapeHtml(item.title)}">
            ${Object.entries(wishlistStatusLabels).map(([value, label]) => `
              <option value="${value}" ${item.status === value ? 'selected' : ''}>${label}</option>
            `).join('')}
          </select>
        </div>
        <h3>${escapeHtml(item.title)}</h3>
        ${item.content ? `<p>${escapeHtml(item.content)}</p>` : ''}
        <div class="journal-item-actions">
          <button type="button" class="journal-text-action" data-edit-wishlist="${escapeHtml(item.id)}">Sửa</button>
          <button type="button" class="journal-text-action danger" data-delete-entry="${escapeHtml(item.id)}">Xóa</button>
        </div>
      </article>
    `).join('');
  }

  function changeTab(tabName) {
    document.querySelectorAll('.journal-tab').forEach(tab => {
      const selected = tab.dataset.tab === tabName;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    document.querySelectorAll('.journal-panel').forEach(panel => {
      panel.hidden = panel.dataset.panel !== tabName;
    });
  }

  function resetWeightForm() {
    $('weight-form').reset();
    $('weight-date').value = dateForSelectedMonth();
  }

  function fillWeightForDate() {
    const entry = entries.weights.find(item => item.date === $('weight-date').value);
    $('weight-value').value = entry ? entry.weight : '';
    $('weight-note').value = entry ? entry.content : '';
  }

  function resetMemoryForm() {
    $('memory-form').reset();
    editingMemoryId = null;
    $('memory-form').dataset.editingId = '';
    $('memory-date').value = dateForSelectedMonth();
    $('memory-form-eyebrow').textContent = 'GIỮ LẠI ĐIỀU ĐÁNG NHỚ';
    $('memory-form-title').textContent = 'Một điều của tháng này';
    $('memory-save').textContent = 'Lưu kỷ niệm';
    $('memory-cancel').hidden = true;
  }

  function resetMealForm() {
    $('meal-form').reset();
    editingMealId = null;
    $('meal-form').dataset.editingId = '';
    $('meal-date').value = dateForSelectedMonth();
    $('meal-time').value = getLocalTime();
    $('meal-calorie-reason').value = '';
    $('meal-estimate-result').textContent = '';
    $('meal-form-eyebrow').textContent = 'GHI LẠI BỮA ĂN';
    $('meal-form-title').textContent = 'Hôm nay bạn ăn gì?';
    $('meal-save').textContent = 'Lưu bữa ăn';
    $('meal-cancel').hidden = true;
  }

  function resetWishlistForm() {
    $('wishlist-form').reset();
    editingWishlistId = null;
    $('wishlist-form').dataset.editingId = '';
    $('wishlist-form-eyebrow').textContent = 'ĐIỀU BẠN MUỐN LÀM, CÓ THỂ LÀM ĐƯỢC';
    $('wishlist-form-title').textContent = 'Thêm vào wishlist';
    $('wishlist-save').textContent = 'Thêm mong muốn';
    $('wishlist-cancel').hidden = true;
  }

  function setSubmitting(button, isSubmitting, idleText) {
    button.disabled = isSubmitting;
    button.textContent = isSubmitting ? 'Đang lưu…' : idleText;
  }

  async function submitWeight(event) {
    event.preventDefault();
    const button = $('weight-save');
    setSubmitting(button, true, 'Lưu lần cân');
    try {
      await request('/api/journal', 'POST', {
        type: 'weight',
        date: $('weight-date').value,
        weight: Number($('weight-value').value),
        content: $('weight-note').value
      });
      selectedMonth = $('weight-date').value.slice(0, 7);
      announce('Đã lưu cân nặng');
      resetWeightForm();
      await loadEntries();
    } catch (error) {
      console.error('[journal] Cannot save weight:', error);
      announce(error.message || 'Không thể lưu cân nặng', 'error');
    } finally {
      setSubmitting(button, false, 'Lưu lần cân');
    }
  }

  async function submitMemory(event) {
    event.preventDefault();
    const button = $('memory-save');
    const editing = Boolean(editingMemoryId);
    const id = editingMemoryId;
    const body = {
      type: 'memory',
      date: $('memory-date').value,
      title: $('memory-title').value,
      content: $('memory-content').value
    };
    setSubmitting(button, true, editing ? 'Cập nhật kỷ niệm' : 'Lưu kỷ niệm');
    try {
      await request(editing ? `/api/journal/${encodeURIComponent(id)}` : '/api/journal', editing ? 'PUT' : 'POST', body);
      selectedMonth = body.date.slice(0, 7);
      announce(editing ? 'Đã cập nhật kỷ niệm' : 'Đã lưu kỷ niệm');
      resetMemoryForm();
      await loadEntries();
    } catch (error) {
      console.error('[journal] Cannot save memory:', error);
      announce(error.message || 'Không thể lưu kỷ niệm', 'error');
    } finally {
      setSubmitting(button, false, editingMemoryId ? 'Cập nhật kỷ niệm' : 'Lưu kỷ niệm');
    }
  }

  async function submitMeal(event) {
    event.preventDefault();
    const button = $('meal-save');
    const editing = Boolean(editingMealId);
    const id = editingMealId;
    const body = {
      type: 'meal',
      title: $('meal-title').value,
      date: $('meal-date').value,
      mealTime: $('meal-time').value,
      content: $('meal-details').value,
      calories: Number($('meal-calories').value),
      calorieReason: $('meal-calorie-reason').value
    };
    const idleText = editing ? 'Cập nhật bữa ăn' : 'Lưu bữa ăn';
    setSubmitting(button, true, idleText);
    try {
      await request(editing ? `/api/journal/${encodeURIComponent(id)}` : '/api/journal', editing ? 'PUT' : 'POST', body);
      selectedMonth = body.date.slice(0, 7);
      announce(editing ? 'Đã cập nhật bữa ăn' : 'Đã lưu bữa ăn');
      resetMealForm();
      await loadEntries();
    } catch (error) {
      console.error('[journal] Cannot save meal:', error);
      announce(error.message || 'Không thể lưu bữa ăn', 'error');
    } finally {
      setSubmitting(button, false, idleText);
    }
  }

  function clearMealEstimate() {
    if ($('meal-calorie-reason').value) $('meal-calories').value = '';
    $('meal-calorie-reason').value = '';
    $('meal-estimate-result').textContent = '';
  }

  async function estimateMealCalories() {
    const button = $('meal-estimate');
    const food = $('meal-title').value.trim();
    if (!food) {
      announce('Hãy nhập tên món ăn trước khi ước tính', 'error');
      $('meal-title').focus();
      return;
    }
    const idleText = '✦ AI ước tính calo';
    setSubmitting(button, true, idleText);
    $('meal-estimate-result').textContent = 'AI đang ước tính khẩu phần...';
    try {
      const result = await request('/api/ai/estimate-calories', 'POST', {
        food,
        details: $('meal-details').value
      });
      $('meal-calories').value = result.calories;
      $('meal-calorie-reason').value = result.reason;
      $('meal-estimate-result').textContent = `Ước tính ${formatCalories(result.calories)} kcal · ${result.reason}`;
    } catch (error) {
      console.error('[journal] Cannot estimate meal calories:', error);
      $('meal-estimate-result').textContent = '';
      announce(error.message || 'Không thể ước tính calo', 'error');
    } finally {
      setSubmitting(button, false, idleText);
    }
  }

  async function submitWishlist(event) {
    event.preventDefault();
    const button = $('wishlist-save');
    const editing = Boolean(editingWishlistId);
    const id = editingWishlistId;
    const existing = entries.wishlist.find(item => item.id === id);
    const body = {
      type: 'wishlist',
      title: $('wishlist-title').value,
      category: $('wishlist-category').value,
      content: $('wishlist-content').value,
      status: existing?.status || 'want'
    };
    const idleText = editing ? 'Cập nhật mong muốn' : 'Thêm mong muốn';
    setSubmitting(button, true, idleText);
    try {
      await request(editing ? `/api/journal/${encodeURIComponent(id)}` : '/api/journal', editing ? 'PUT' : 'POST', body);
      if (!editing) setWishlistFilter('all');
      announce(editing ? 'Đã cập nhật wishlist' : 'Đã thêm vào wishlist');
      resetWishlistForm();
      await loadEntries();
    } catch (error) {
      console.error('[journal] Cannot save wishlist entry:', error);
      announce(error.message || 'Không thể lưu wishlist', 'error');
    } finally {
      setSubmitting(button, false, editingWishlistId ? 'Cập nhật mong muốn' : 'Thêm mong muốn');
    }
  }

  async function deleteEntry(id) {
    if (!window.confirm('Xóa ghi chép này? Hành động này không thể hoàn tác.')) return;
    try {
      await request(`/api/journal/${encodeURIComponent(id)}`, 'DELETE');
      if (id === editingMemoryId) resetMemoryForm();
      if (id === editingMealId) resetMealForm();
      if (id === editingWishlistId) resetWishlistForm();
      announce('Đã xóa ghi chép');
      await loadEntries();
    } catch (error) {
      console.error('[journal] Cannot delete entry:', error);
      announce(error.message || 'Không thể xóa ghi chép', 'error');
    }
  }

  function editWeight(id) {
    const entry = entries.weights.find(item => item.id === id);
    if (!entry) return;
    $('weight-date').value = entry.date;
    $('weight-value').value = entry.weight;
    $('weight-note').value = entry.content || '';
    $('weight-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('weight-value').focus({ preventScroll: true });
  }

  function editMemory(id) {
    const entry = entries.memories.find(item => item.id === id);
    if (!entry) return;
    editingMemoryId = id;
    $('memory-form').dataset.editingId = id;
    $('memory-date').value = entry.date;
    $('memory-title').value = entry.title;
    $('memory-content').value = entry.content || '';
    $('memory-form-eyebrow').textContent = 'ĐANG CHỈNH SỬA';
    $('memory-form-title').textContent = 'Cập nhật kỷ niệm';
    $('memory-save').textContent = 'Cập nhật kỷ niệm';
    $('memory-cancel').hidden = false;
    $('memory-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function editMeal(id) {
    const entry = entries.meals.find(item => item.id === id);
    if (!entry) return;
    editingMealId = id;
    $('meal-form').dataset.editingId = id;
    $('meal-title').value = entry.title;
    $('meal-date').value = entry.date;
    $('meal-time').value = entry.mealTime;
    $('meal-details').value = entry.content || '';
    $('meal-calories').value = entry.calories;
    $('meal-calorie-reason').value = entry.calorieReason || '';
    $('meal-estimate-result').textContent = entry.calorieReason
      ? `Ước tính ${formatCalories(entry.calories)} kcal · ${entry.calorieReason}`
      : '';
    $('meal-form-eyebrow').textContent = 'ĐANG CHỈNH SỬA';
    $('meal-form-title').textContent = 'Cập nhật bữa ăn';
    $('meal-save').textContent = 'Cập nhật bữa ăn';
    $('meal-cancel').hidden = false;
    $('meal-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function editWishlist(id) {
    const entry = entries.wishlist.find(item => item.id === id);
    if (!entry) return;
    editingWishlistId = id;
    $('wishlist-form').dataset.editingId = id;
    $('wishlist-title').value = entry.title;
    $('wishlist-category').value = entry.category || '';
    $('wishlist-content').value = entry.content || '';
    $('wishlist-form-eyebrow').textContent = 'ĐANG CHỈNH SỬA';
    $('wishlist-form-title').textContent = 'Cập nhật mong muốn';
    $('wishlist-save').textContent = 'Cập nhật mong muốn';
    $('wishlist-cancel').hidden = false;
    $('wishlist-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function updateWishlistStatus(id, status) {
    const item = entries.wishlist.find(entry => entry.id === id);
    if (!item) return;
    try {
      await request(`/api/journal/${encodeURIComponent(id)}`, 'PUT', {
        type: 'wishlist',
        title: item.title,
        content: item.content || '',
        category: item.category || '',
        status
      });
      announce(status === 'done' ? 'Đã đánh dấu hoàn thành' : 'Đã cập nhật trạng thái');
      await loadEntries();
    } catch (error) {
      console.error('[journal] Cannot update wishlist status:', error);
      announce(error.message || 'Không thể cập nhật trạng thái', 'error');
      renderWishlist();
    }
  }

  function setWishlistFilter(filter) {
    selectedWishlistFilter = filter;
    document.querySelectorAll('.wishlist-filter').forEach(button => {
      button.classList.toggle('active', button.dataset.filter === filter);
    });
    renderWishlist();
  }

  function shiftMonth(amount) {
    const next = monthDate(selectedMonth);
    next.setMonth(next.getMonth() + amount);
    selectedMonth = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
    resetWeightForm();
    resetMemoryForm();
    if (!editingMealId) resetMealForm();
    loadEntries();
  }

  function bindEvents() {
    $('journal-month').addEventListener('change', () => {
      if (!/^\d{4}-\d{2}$/.test($('journal-month').value)) return;
      selectedMonth = $('journal-month').value;
      resetWeightForm();
      resetMemoryForm();
      if (!editingMealId) resetMealForm();
      loadEntries();
    });
    $('journal-month-prev').addEventListener('click', () => shiftMonth(-1));
    $('journal-month-next').addEventListener('click', () => shiftMonth(1));
    $('weight-form').addEventListener('submit', submitWeight);
    $('weight-date').addEventListener('change', fillWeightForDate);
    $('memory-form').addEventListener('submit', submitMemory);
    $('memory-cancel').addEventListener('click', resetMemoryForm);
    $('meal-form').addEventListener('submit', submitMeal);
    $('meal-estimate').addEventListener('click', estimateMealCalories);
    $('meal-cancel').addEventListener('click', resetMealForm);
    $('meal-title').addEventListener('input', clearMealEstimate);
    $('meal-details').addEventListener('input', clearMealEstimate);
    $('wishlist-form').addEventListener('submit', submitWishlist);
    $('wishlist-cancel').addEventListener('click', resetWishlistForm);
    $('journal-export').addEventListener('click', () => window.globalUtils?.exportModule('journal'));

    document.querySelectorAll('.journal-tab').forEach(tab => {
      tab.addEventListener('click', () => changeTab(tab.dataset.tab));
      tab.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        const tabs = [...document.querySelectorAll('.journal-tab')];
        const index = tabs.indexOf(tab);
        const direction = event.key === 'ArrowRight' ? 1 : -1;
        const next = tabs[(index + direction + tabs.length) % tabs.length];
        event.preventDefault();
        next.focus();
        changeTab(next.dataset.tab);
      });
    });

    document.querySelectorAll('.wishlist-filter').forEach(button => {
      button.addEventListener('click', () => {
        setWishlistFilter(button.dataset.filter);
      });
    });

    document.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target) return;
      if (target.dataset.editWeight) editWeight(target.dataset.editWeight);
      if (target.dataset.editMemory) editMemory(target.dataset.editMemory);
      if (target.dataset.editMeal) editMeal(target.dataset.editMeal);
      if (target.dataset.editWishlist) editWishlist(target.dataset.editWishlist);
      if (target.dataset.deleteEntry) deleteEntry(target.dataset.deleteEntry);
    });

    document.addEventListener('change', event => {
      const select = event.target.closest('select[data-wishlist-status]');
      if (select) updateWishlistStatus(select.dataset.wishlistStatus, select.value);
    });
  }

  $('nav-date').textContent = new Date().toLocaleDateString('vi-VN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
  $('journal-month').value = selectedMonth;
  $('weight-date').value = dateForSelectedMonth();
  $('memory-date').value = dateForSelectedMonth();
  $('meal-date').value = dateForSelectedMonth();
  $('meal-time').value = getLocalTime();
  window.getJournalAIContext = getJournalAIContext;
  bindEvents();
  loadEntries();
})();
