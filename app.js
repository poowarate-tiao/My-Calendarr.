/* ============================================================
   My Calendarr — App logic v3
   ============================================================ */

const PAY_PER_SHIFT = 580;

const STORAGE_KEYS = {
  shifts: 'mycalendarr_shifts',
  agenda: 'mycalendarr_agenda',
  specialDays: 'mycalendarr_special_days',
  theme: 'mycalendarr_theme',
  location: 'mycalendarr_location_v2',   // v2: clears old Bangkok cache
  weatherCache: 'mycalendarr_weather_cache_v2',
  hourlyCache: 'mycalendarr_weather_hourly_cache'
};

const monthNames = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน',
                     'กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
const weekdayNames = ['อา','จ','อ','พ','พฤ','ศ','ส'];
const weekdayFullNames = ['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัสบดี','ศุกร์','เสาร์'];

const SPECIAL_DAY_COLORS = [
  { key: 'red',    hex: '#AD2B10', hexDark: '#E95C4B' },
  { key: 'gold',   hex: '#E2A300', hexDark: '#F2C879' },
  { key: 'teal',   hex: '#6BAAAE', hexDark: '#8FD0D4' },
  { key: 'blue',   hex: '#3356AA', hexDark: '#7C9EFF' },
  { key: 'purple', hex: '#8A5FBF', hexDark: '#C7A8F2' },
  { key: 'green',  hex: '#3E8E5A', hexDark: '#7FD9A0' },
  { key: 'pink',   hex: '#D9698A', hexDark: '#F4A6BF' }
];

const PRIORITIES = [
  { key: 'red',    label: 'ทำทันที',            cls: 'priority-red' },
  { key: 'blue',   label: 'ทำตามแผน',           cls: 'priority-blue' },
  { key: 'yellow', label: 'ทำตอนว่าง/ให้คนอื่นช่วย', cls: 'priority-yellow' },
  { key: 'green',  label: 'ทำทีหลัง',            cls: 'priority-green' }
];

// ---------- State ----------
let shifts = loadJSON(STORAGE_KEYS.shifts, {});           // { "Y-M-D": "morning" | "afternoon" }
let agenda = loadJSON(STORAGE_KEYS.agenda, {});           // { "Y-M-D": [ {start, end, text, priority, extra} ] }
let specialDays = loadJSON(STORAGE_KEYS.specialDays, {}); // { "Y-M-D": { label, color } }
let userLocation = loadJSON(STORAGE_KEYS.location, null); // { lat, lon }

const today = new Date();
let viewYear = today.getFullYear();
let viewMonth = today.getMonth(); // 0-indexed

let activeDayKey = null; // currently open in day modal
let activeSpecialDate = null; // for special day modal prefill

// time picker state
let timePickerTarget = null; // function to call with "HH:MM" or null
let timePickerHour = 0;
let timePickerMinute = 0;

// ---------- Storage helpers ----------
function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // storage unavailable — fail silently, app still works in-session
  }
}

// ---------- Date helpers ----------
function dayKey(y, m, d) {
  return `${y}-${m + 1}-${d}`;
}

function pad2(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

function currentThemeIsDark() {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

// ---------- Theme ----------
function initTheme() {
  const saved = localStorage.getItem(STORAGE_KEYS.theme);
  const theme = saved === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem(STORAGE_KEYS.theme, next);
  renderCalendar();
  renderSummary();
}

// ---------- Real-time clock + date (Thailand timezone) ----------
function getThailandNow() {
  // Asia/Bangkok = UTC+7, no DST
  const now = new Date();
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  return new Date(utcMs + 7 * 3600000);
}

function updateClock() {
  const now = getThailandNow();
  const h = pad2(now.getHours());
  const m = pad2(now.getMinutes());
  const s = pad2(now.getSeconds());
  document.getElementById('clockLabel').textContent = `${h}:${m}:${s}`;

  const dow = weekdayFullNames[now.getDay()];
  const day = now.getDate();
  const month = monthNames[now.getMonth()];
  const year = now.getFullYear();
  document.getElementById('todayLabel').textContent = `วัน${dow}ที่ ${day} ${month} ${year}`;
}

// ---------- Weather (Open-Meteo, no API key) ----------
const weatherCodeMap = {
  0:  { icon: 'ti-sun', label: 'ฟ้าใส' },
  1:  { icon: 'ti-sun', label: 'แจ่มใส' },
  2:  { icon: 'ti-cloud', label: 'มีเมฆบางส่วน' },
  3:  { icon: 'ti-cloud-filled', label: 'มีเมฆมาก' },
  45: { icon: 'ti-mist', label: 'หมอก' },
  48: { icon: 'ti-mist', label: 'หมอกน้ำแข็ง' },
  51: { icon: 'ti-droplet', label: 'ฝนปรอยเล็กน้อย' },
  53: { icon: 'ti-droplet', label: 'ฝนปรอย' },
  55: { icon: 'ti-droplet-filled', label: 'ฝนปรอยหนัก' },
  61: { icon: 'ti-cloud-rain', label: 'ฝนเล็กน้อย' },
  63: { icon: 'ti-cloud-rain', label: 'ฝนปานกลาง' },
  65: { icon: 'ti-cloud-rain', label: 'ฝนหนัก' },
  71: { icon: 'ti-snowflake', label: 'หิมะเล็กน้อย' },
  73: { icon: 'ti-snowflake', label: 'หิมะปานกลาง' },
  75: { icon: 'ti-snowflake', label: 'หิมะหนัก' },
  80: { icon: 'ti-cloud-rain', label: 'ฝนซู่ๆ' },
  81: { icon: 'ti-cloud-rain', label: 'ฝนซู่ๆปานกลาง' },
  82: { icon: 'ti-cloud-storm', label: 'ฝนซู่ๆรุนแรง' },
  95: { icon: 'ti-cloud-storm', label: 'พายุฝนฟ้าคะนอง' },
  96: { icon: 'ti-cloud-storm', label: 'พายุฝนฟ้าคะนองมีลูกเห็บ' },
  99: { icon: 'ti-cloud-storm', label: 'พายุฝนฟ้าคะนองรุนแรง' }
};

function setWeatherDisplay(tempC, code, locationName) {
  const info = weatherCodeMap[code] || { icon: 'ti-cloud', label: 'ไม่ทราบสภาพอากาศ' };
  const iconEl = document.getElementById('weatherIcon');
  iconEl.className = `ti ${info.icon}`;
  const locPart = locationName ? `${locationName} · ` : '';
  document.getElementById('weatherLabel').textContent = `${locPart}${Math.round(tempC)}°C · ${info.label}`;
}

async function reverseGeocode(lat, lon) {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json&accept-language=th`, {
      headers: { 'User-Agent': 'MyCalendarr/1.0' }
    });
    const data = await res.json();
    const addr = data.address || {};
    // Thai address hierarchy: amphoe (district) → province
    // Nominatim returns: village/hamlet/suburb → county(amphoe) → state(จังหวัด)
    const district = addr.county || addr.city_district || addr.suburb || addr.neighbourhood || addr.village || addr.hamlet;
    const province = addr.state || addr.city || addr.town;
    const parts = [district, province].filter(Boolean);
    return parts.slice(0, 2).join(' - ') || null;
  } catch {
    return null;
  }
}

function fetchWeather(lat, lon) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true&hourly=temperature_2m,weathercode&timezone=Asia%2FBangkok`;
  const cachedLoc = loadJSON(STORAGE_KEYS.location, null);
  const locationName = cachedLoc && cachedLoc.name ? cachedLoc.name : null;

  fetch(url)
    .then(res => {
      if (!res.ok) throw new Error('weather fetch failed');
      return res.json();
    })
    .then(async data => {
      const cw = data.current_weather;
      if (!cw) throw new Error('no current_weather');

      // Get location name — always re-geocode to ensure accuracy with current coords
      let locName = locationName;
      if (!locName || locName.includes('เขต') || locName.includes('กรุงเทพมหานคร')) {
        locName = await reverseGeocode(lat, lon);
        if (locName) {
          const locData = loadJSON(STORAGE_KEYS.location, {});
          locData.name = locName;
          saveJSON(STORAGE_KEYS.location, locData);
        }
      }

      setWeatherDisplay(cw.temperature, cw.weathercode, locName);
      saveJSON(STORAGE_KEYS.weatherCache, {
        temp: cw.temperature,
        code: cw.weathercode,
        location: locName,
        time: Date.now()
      });

      if (data.hourly && data.hourly.time) {
        saveJSON(STORAGE_KEYS.hourlyCache, {
          time: data.hourly.time,
          temperature: data.hourly.temperature_2m,
          weathercode: data.hourly.weathercode,
          fetchedAt: Date.now()
        });
      }
    })
    .catch(() => {
      const cached = loadJSON(STORAGE_KEYS.weatherCache, null);
      if (cached) {
        setWeatherDisplay(cached.temp, cached.code, cached.location || locationName);
      } else {
        document.getElementById('weatherLabel').textContent = 'ไม่สามารถโหลดสภาพอากาศ';
      }
    });
}

function initWeather() {
  // Reset stale Bangkok cache (will be empty with new v2 key anyway)
  if (userLocation && userLocation.name && (
    userLocation.name.includes('เขต') ||
    userLocation.name.includes('กรุงเทพ')
  )) {
    userLocation = { lat: userLocation.lat, lon: userLocation.lon };
    saveJSON(STORAGE_KEYS.location, userLocation);
  }

  if (userLocation && typeof userLocation.lat === 'number' && typeof userLocation.lon === 'number') {
    const cached = loadJSON(STORAGE_KEYS.weatherCache, null);
    if (cached) {
      setWeatherDisplay(cached.temp, cached.code, cached.location || userLocation.name || null);
    }
    fetchWeather(userLocation.lat, userLocation.lon);
    return;
  }

  if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        userLocation = { lat, lon };
        saveJSON(STORAGE_KEYS.location, userLocation);
        fetchWeather(lat, lon);
      },
      () => {
        // Default to กำแพงแสน นครปฐม
        userLocation = { lat: 14.0158, lon: 99.9554, name: 'กำแพงแสน - นครปฐม' };
        saveJSON(STORAGE_KEYS.location, userLocation);
        fetchWeather(userLocation.lat, userLocation.lon);
      },
      { timeout: 8000 }
    );
  } else {
    userLocation = { lat: 14.0158, lon: 99.9554, name: 'กำแพงแสน - นครปฐม' };
    saveJSON(STORAGE_KEYS.location, userLocation);
    fetchWeather(userLocation.lat, userLocation.lon);
  }
}

// ---------- Weather hourly tooltip ----------
function openWeatherModal() {
  const cached = loadJSON(STORAGE_KEYS.hourlyCache, null);
  const overlay = document.getElementById('weatherModalOverlay');
  const currentDiv = document.getElementById('weatherModalCurrent');
  const hourlyRow = document.getElementById('weatherModalHourly');
  
  // current weather display
  const cachedCurrent = loadJSON(STORAGE_KEYS.weatherCache, null);
  currentDiv.innerHTML = '';
  if (cachedCurrent) {
    const info = weatherCodeMap[cachedCurrent.code] || { icon: 'ti-cloud', label: 'ไม่ทราบ' };
    const icon = document.createElement('i');
    icon.className = `ti ${info.icon}`;
    icon.setAttribute('aria-hidden','true');
    const textWrap = document.createElement('div');
    const tempEl = document.createElement('div');
    tempEl.className = 'weather-modal-temp';
    tempEl.textContent = Math.round(cachedCurrent.temp) + '°C';
    const labelEl = document.createElement('div');
    labelEl.className = 'weather-modal-label';
    labelEl.textContent = info.label;
    textWrap.appendChild(tempEl);
    textWrap.appendChild(labelEl);
    currentDiv.appendChild(icon);
    currentDiv.appendChild(textWrap);
  } else {
    currentDiv.textContent = 'กำลังโหลด...';
  }

  // hourly row
  hourlyRow.innerHTML = '';
  if (!cached) {
    const p = document.createElement('p');
    p.textContent = 'ยังไม่มีข้อมูลพยากรณ์รายชั่วโมง ลองชี้ที่อุณหภูมิอีกครั้ง';
    p.style.color = 'var(--text-tertiary)';
    hourlyRow.appendChild(p);
  } else {
    const now = getThailandNow();
    const todayStr = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    const currentHour = now.getHours();
    let currentEl = null;

    for (let i = 0; i < cached.time.length; i++) {
      const t = cached.time[i];
      if (!t.startsWith(todayStr)) continue;
      const hourNum = parseInt(t.slice(11, 13), 10);
      const temp = Math.round(cached.temperature[i]);
      const code = cached.weathercode[i];
      const info = weatherCodeMap[code] || { icon: 'ti-cloud', label: '' };

      const item = document.createElement('div');
      item.className = 'weather-hourly-item';
      if (hourNum === currentHour) { item.classList.add('current-hour'); currentEl = item; }
      item.innerHTML = `<span class="wh-time">${pad2(hourNum)}:00</span><i class="ti ${info.icon}" aria-hidden="true"></i><span class="wh-temp">${temp}°</span><span class="wh-label">${info.label}</span>`;
      hourlyRow.appendChild(item);
    }

    if (currentEl) {
      setTimeout(() => { currentEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }); }, 60);
    }
  }

  // Add location to title
  const locCache = loadJSON(STORAGE_KEYS.location, null);
  const locStr = locCache && locCache.name ? ` — ${locCache.name}` : '';
  overlay.classList.add('open');
  document.getElementById('weatherModalTitle').innerHTML =
    `<i class="ti ti-cloud" aria-hidden="true"></i> พยากรณ์อากาศวันนี้${locStr}`;
}

function hideWeatherTooltip() {
  // no-op: weather now opens as modal
}

// ---------- Rendering: weekday header ----------
function renderWeekdayRow() {
  const row = document.getElementById('weekdayRow');
  row.innerHTML = '';
  weekdayNames.forEach(name => {
    const cell = document.createElement('div');
    cell.className = 'weekday-cell';
    cell.textContent = name;
    row.appendChild(cell);
  });
}

// ---------- Color helpers ----------
function getSpecialColorHex(colorKey) {
  const entry = SPECIAL_DAY_COLORS.find(c => c.key === colorKey) || SPECIAL_DAY_COLORS[0];
  return currentThemeIsDark() ? entry.hexDark : entry.hex;
}

// determine if a hex color is "light" (for contrast decisions)
function isColorLight(hex) {
  const c = hex.replace('#', '');
  const r = parseInt(c.substring(0, 2), 16);
  const g = parseInt(c.substring(2, 4), 16);
  const b = parseInt(c.substring(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6;
}

// ---------- Rendering: calendar grid ----------
function renderCalendar() {
  hideDayTooltip();

  document.getElementById('monthLabel').textContent = `${monthNames[viewMonth]} ${viewYear}`;

  const grid = document.getElementById('calendarGrid');
  grid.innerHTML = '';

  const holidaysThisYear = getHolidaysForYear(viewYear);

  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  for (let i = 0; i < firstDayOfWeek; i++) {
    const blank = document.createElement('div');
    blank.className = 'day-cell day-empty';
    grid.appendChild(blank);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const cell = buildDayCell(d, holidaysThisYear);
    grid.appendChild(cell);
  }
}

function buildDayCell(d, holidaysThisYear) {
  const key = dayKey(viewYear, viewMonth, d);
  const dow = new Date(viewYear, viewMonth, d).getDay();
  const isWeekend = (dow === 0 || dow === 6);

  const mdKey = `${viewMonth + 1}-${d}`;
  const holidayInfo = holidaysThisYear[mdKey];
  const special = specialDays[key];

  const shift = shifts[key];
  const items = agenda[key] || [];

  const cell = document.createElement('div');
  cell.className = 'day-cell';
  cell.dataset.key = key;

  const isToday = (viewYear === today.getFullYear() && viewMonth === today.getMonth() && d === today.getDate());

  // Determine background: if both a "feature" (holiday/special/weekend) AND a shift exist, split the cell.
  const isActualHoliday = !!(holidayInfo && (holidayInfo.type === 'holiday'));
  const isObservance = !!(holidayInfo && holidayInfo.type === 'observance');
  const hasFeature = isActualHoliday || !!special || isWeekend;
  const hasShift = !!shift;

  let cellBgIsLight = true; // for note-dot contrast on the cell as a whole
  let featureColor = null;
  let featureTextColor = null;

  if (hasFeature) {
    if (isActualHoliday) {
      featureColor = getComputedColor('--holiday-bg');
      featureTextColor = getComputedColor('--holiday-text');
    } else if (special) {
      featureColor = getSpecialColorHex(special.color);
      featureTextColor = isColorLight(featureColor) ? '#1F2D33' : '#FFFFFF';
    } else {
      featureColor = getComputedColor('--weekend-bg');
      featureTextColor = getComputedColor('--weekend-text');
    }
  }

  if (hasFeature && hasShift) {
    cell.classList.add('is-split');
    const top = document.createElement('span');
    top.className = 'split-bg-top';
    top.style.background = featureColor;

    const shiftColor = getComputedColor(shift === 'morning' ? '--morning-bg' : '--afternoon-bg');
    const bottom = document.createElement('span');
    bottom.className = 'split-bg-bottom';
    bottom.style.background = shiftColor;

    cell.appendChild(top);
    cell.appendChild(bottom);

    cellBgIsLight = isColorLight(shiftColor) || isColorLight(featureColor);
  } else if (hasShift) {
    cell.classList.add(shift === 'morning' ? 'is-morning' : 'is-afternoon');
    cellBgIsLight = isColorLight(getComputedColor(shift === 'morning' ? '--morning-bg' : '--afternoon-bg'));
  } else if (isActualHoliday) {
    cell.classList.add('is-holiday');
    cellBgIsLight = isColorLight(featureColor);
  } else if (special) {
    cell.classList.add('is-special');
    cell.style.background = featureColor;
    cellBgIsLight = isColorLight(featureColor);
  } else if (isWeekend) {
    cell.classList.add('is-weekend');
    cellBgIsLight = isColorLight(featureColor);
  } else {
    cellBgIsLight = isColorLight(getComputedColor('--bg-card-soft'));
  }

  if (isToday) cell.classList.add('is-today');

  // day number
  const num = document.createElement('span');
  num.className = 'day-number';
  num.textContent = d;
  if (hasFeature) {
    num.style.color = featureTextColor;
  }
  cell.appendChild(num);

  // shift label
  if (shift === 'morning' || shift === 'afternoon') {
    const label = document.createElement('span');
    label.className = 'day-shift-label';
    label.textContent = shift === 'morning' ? 'เช้า' : 'บ่าย';
    if (hasFeature) {
      label.style.color = getComputedColor(shift === 'morning' ? '--morning-text' : '--afternoon-text');
    }
    cell.appendChild(label);
  }

  // label text for holiday/special — shown alongside the day number (top half when split)
  let tooltipTitle = null;
  let tooltipDesc = null;

  if (holidayInfo) {
    tooltipTitle = holidayInfo.name;
    tooltipDesc = holidayInfo.desc;
  } else if (special) {
    tooltipTitle = special.label;
  }

  {
    let labelText = '';
    if (isActualHoliday) {
      labelText = holidayInfo.name;
    } else if (special) {
      labelText = special.label;
    }
    if (labelText) {
      const hl = document.createElement('div');
      hl.className = 'day-holiday-label';
      if (hasFeature) hl.style.color = featureTextColor;

      const inner = document.createElement('span');
      inner.className = 'day-holiday-label-text';
      inner.textContent = labelText;
      hl.appendChild(inner);

      cell.appendChild(hl);
    }
  }

  // international day dot
  if (holidayInfo && holidayInfo.type === 'international') {
    const dot = document.createElement('span');
    dot.className = 'day-international-dot';
    cell.appendChild(dot);
    if (!tooltipTitle) {
      tooltipTitle = holidayInfo.name;
      tooltipDesc = holidayInfo.desc;
    }
  }

  // agenda dot — contrast-aware
  if (items.length > 0) {
    const dot = document.createElement('span');
    dot.className = 'day-agenda-dot ' + (cellBgIsLight ? 'dot-on-light' : 'dot-on-dark');
    cell.appendChild(dot);
  }

  // Observance dot (วันสำคัญที่ไม่ใช่วันหยุดราชการ)
  if (isObservance) {
    const obsDot = document.createElement('span');
    obsDot.className = 'day-observance-dot';
    obsDot.title = holidayInfo.name;
    cell.appendChild(obsDot);
    if (!tooltipTitle) { tooltipTitle = holidayInfo.name; tooltipDesc = holidayInfo.desc; }
  }

  // Priority dots — show all unique priorities of the day (bottom-right)
  const uniquePriorities = [...new Set((items || []).map(it => it.priority).filter(Boolean))];
  const priorityOrder = ['red', 'blue', 'yellow', 'green'];
  uniquePriorities.sort((a,b) => priorityOrder.indexOf(a) - priorityOrder.indexOf(b));

  if (uniquePriorities.length > 0) {
    const dotsWrap = document.createElement('div');
    dotsWrap.className = 'day-priority-dots';
    uniquePriorities.slice(0,4).forEach(p => {
      const dot = document.createElement('span');
      dot.className = `day-priority-dot priority-${p}`;
      dotsWrap.appendChild(dot);
    });
    cell.appendChild(dotsWrap);
  }

  // build combined tooltip (holiday/special + shift + agenda) — full detail, no truncation
  attachFullDayTooltip(cell, key, d, holidayInfo, special, shift, items);

  // click = cycle shift, dblclick = open day modal
  cell.addEventListener('click', () => cycleShift(key));
  cell.addEventListener('dblclick', (e) => {
    e.preventDefault();
    openDayModal(key, d);
  });

  return cell;
}

// read a CSS variable's resolved value
let _cssVarCache = {};
function getComputedColor(varName) {
  const theme = document.documentElement.getAttribute('data-theme') || 'light';
  const cacheKey = theme + varName;
  if (_cssVarCache[cacheKey]) return _cssVarCache[cacheKey];
  const val = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  _cssVarCache[cacheKey] = val;
  return val;
}

function clearCssVarCache() {
  _cssVarCache = {};
}

function prefillSpecialDayForm(key) {
  const [y, m, d] = key.split('-').map(Number);
  document.getElementById('specialDate').value = `${y}-${pad2(m)}-${pad2(d)}`;
  openSpecialDayModal();
}

function cycleShift(key) {
  const current = shifts[key];
  let next;
  if (!current) next = 'morning';
  else if (current === 'morning') next = 'afternoon';
  else next = null;

  if (next) {
    shifts[key] = next;
  } else {
    delete shifts[key];
  }
  saveJSON(STORAGE_KEYS.shifts, shifts);
  renderCalendar();
  renderSummary();
}

// ---------- Full-detail tooltip (hover / long-press) ----------
let longPressTimer = null;

function attachFullDayTooltip(el, key, dayNum, holidayInfo, special, shift, items) {
  const hasContent = !!(holidayInfo) || !!special || !!shift || (items && items.length > 0);
  if (!hasContent) return;

  el.addEventListener('mouseenter', () => showDayTooltip(key, dayNum, holidayInfo, special, shift, items));
  el.addEventListener('mouseleave', hideDayTooltip);
  el.addEventListener('mousemove', (e) => positionDayTooltip(e));

  el.addEventListener('touchstart', (e) => {
    longPressTimer = setTimeout(() => {
      const touch = e.touches[0];
      showDayTooltip(key, dayNum, holidayInfo, special, shift, items);
      positionDayTooltipAt(touch.clientX, touch.clientY);
    }, 380);
  }, { passive: true });

  el.addEventListener('touchend', () => {
    clearTimeout(longPressTimer);
    hideDayTooltip();
  });
  el.addEventListener('touchmove', () => {
    clearTimeout(longPressTimer);
  });
}

function showDayTooltip(key, dayNum, holidayInfo, special, shift, items) {
  const tooltip = document.getElementById('dayTooltip');
  tooltip.innerHTML = '';

  const dow = new Date(viewYear, viewMonth, dayNum).getDay();
  const titleEl = document.createElement('strong');
  titleEl.textContent = `วัน${weekdayFullNames[dow]}ที่ ${dayNum} ${monthNames[viewMonth]} ${viewYear}`;
  tooltip.appendChild(titleEl);

  if (holidayInfo) {
    const sec = document.createElement('div');
    sec.className = 'tooltip-section';
    const name = document.createElement('div');
    name.style.fontWeight = '700';
    name.textContent = holidayInfo.name;
    sec.appendChild(name);
    if (holidayInfo.desc) {
      const desc = document.createElement('div');
      desc.textContent = holidayInfo.desc;
      sec.appendChild(desc);
    }
    tooltip.appendChild(sec);
  }

  if (special) {
    const sec = document.createElement('div');
    sec.className = 'tooltip-section';
    sec.style.fontWeight = '700';
    sec.textContent = `🏳 ${special.label}`;
    tooltip.appendChild(sec);
  }

  if (shift) {
    const sec = document.createElement('div');
    sec.className = 'tooltip-section';
    const pill = document.createElement('span');
    pill.className = `tooltip-shift-pill ${shift}`;
    pill.textContent = shift === 'morning' ? 'เวรเช้า' : 'เวรบ่าย';
    sec.appendChild(pill);
    tooltip.appendChild(sec);
  }

  if (items && items.length > 0) {
    const sec = document.createElement('div');
    sec.className = 'tooltip-section';
    items.slice().sort((a, b) => (a.start || '').localeCompare(b.start || '')).forEach(item => {
      const line = document.createElement('span');
      line.className = 'tooltip-agenda-line';
      const time = item.start ? (item.end ? `${item.start}-${item.end}` : item.start) : '';
      line.textContent = time ? `${time}  ${item.text || ''}` : (item.text || '');
      sec.appendChild(line);
    });
    tooltip.appendChild(sec);
  }

  tooltip.classList.add('visible');
}

function positionDayTooltip(e) {
  positionDayTooltipAt(e.clientX, e.clientY);
}

function positionDayTooltipAt(x, y) {
  const tooltip = document.getElementById('dayTooltip');
  const offset = 14;
  let left = x + offset;
  let top = y + offset;
  const rect = tooltip.getBoundingClientRect();
  if (left + rect.width > window.innerWidth - 8) left = x - rect.width - offset;
  if (top + rect.height > window.innerHeight - 8) top = y - rect.height - offset;
  tooltip.style.left = `${Math.max(8, left)}px`;
  tooltip.style.top = `${Math.max(8, top)}px`;
}

function hideDayTooltip() {
  document.getElementById('dayTooltip').classList.remove('visible');
}

// ---------- Summary: schedule (priority), monthly log, shift summary ----------
function renderSummary() {
  renderScheduleTable();
  renderLogTable();
  renderMonthlyHistory();
}

function priorityInfo(key) {
  return PRIORITIES.find(p => p.key === key) || null;
}

// Schedule table: all agenda items across the whole dataset that have a priority set,
// shown for the current viewed month, ordered by date then time.
let scheduleShowAllDays = false;

function renderScheduleTable() {
  const tbody = document.getElementById('scheduleBody');
  tbody.innerHTML = '';

  const isViewingCurrentMonth = (viewYear === today.getFullYear() && viewMonth === today.getMonth());

  const rows = [];
  for (const key in agenda) {
    const parts = key.split('-').map(Number);
    const [y, m, d] = parts;
    if (y !== viewYear || (m - 1) !== viewMonth) continue;
    if (!scheduleShowAllDays && isViewingCurrentMonth && d !== today.getDate()) continue;

    (agenda[key] || []).forEach(item => {
      if (item.priority) {
        rows.push({ key, y, m, d, item });
      }
    });
  }

  rows.sort((a, b) => {
    if (a.d !== b.d) return a.d - b.d;
    return (a.item.start || '').localeCompare(b.item.start || '');
  });

  // toggle button (for switching between today-only and full month)
  const heading = document.querySelector('.schedule-card .card-heading');
  if (!document.getElementById('scheduleToggleBtn')) {
    const btn = document.createElement('button');
    btn.id = 'scheduleToggleBtn';
    btn.className = 'link-btn';
    btn.style.marginLeft = 'auto';
    heading.appendChild(btn);
  }
  const toggleBtn = document.getElementById('scheduleToggleBtn');
  if (isViewingCurrentMonth) {
    toggleBtn.style.display = 'inline-flex';
    toggleBtn.innerHTML = scheduleShowAllDays
      ? '<i class="ti ti-calendar-event" aria-hidden="true"></i> แสดงเฉพาะวันนี้'
      : '<i class="ti ti-calendar-month" aria-hidden="true"></i> ดูรายการวันอื่นๆ';
    toggleBtn.onclick = () => {
      scheduleShowAllDays = !scheduleShowAllDays;
      renderScheduleTable();
    };
  } else {
    toggleBtn.style.display = 'none';
  }

  if (rows.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 4;
    td.className = 'summary-empty';
    td.textContent = (!scheduleShowAllDays && isViewingCurrentMonth)
      ? 'ไม่มีรายการที่กำหนดความสำคัญสำหรับวันนี้'
      : 'ยังไม่มีรายการที่กำหนดความสำคัญในเดือนนี้';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  let lastSchedDate = null;
  rows.forEach(({ key, d, item }) => {
    const tr = document.createElement('tr');

    const tdDate = document.createElement('td');
    tdDate.className = 'col-date';
    tdDate.textContent = d !== lastSchedDate ? `${d}` : '';
    lastSchedDate = d;
    tr.appendChild(tdDate);

    const tdTime = document.createElement('td');
    tdTime.className = 'col-time';
    if (item.start) {
      tdTime.textContent = item.end ? `${item.start} - ${item.end}` : item.start;
    } else {
      tdTime.textContent = '—';
      tdTime.style.color = '#B9AD98';
    }
    tr.appendChild(tdTime);

    const tdNote = document.createElement('td');
    tdNote.className = 'col-note';
    tdNote.textContent = item.text || '(ไม่มีรายละเอียด)';
    tr.appendChild(tdNote);

    const tdPriority = document.createElement('td');
    tdPriority.className = 'col-priority';
    const pInfo = priorityInfo(item.priority);
    if (pInfo) {
      const pill = document.createElement('span');
      pill.className = `priority-pill ${pInfo.cls}`;
      pill.innerHTML = `<span class="priority-dot ${pInfo.cls}"></span>${pInfo.label}`;
      tdPriority.appendChild(pill);
    }
    tr.appendChild(tdPriority);

    tr.style.cursor = 'pointer';
    tr.addEventListener('click', () => openDayModal(key, d));

    tbody.appendChild(tr);
  });
}

// Monthly log table — rendered as modal buttons by category
function renderLogTable() {
  const btnWrap = document.getElementById('logBtnWrap');
  if (!btnWrap) return;
  btnWrap.innerHTML = '';

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const allItems = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const key = dayKey(viewYear, viewMonth, d);
    (agenda[key] || []).forEach(item => {
      if (item.text || item.extra || (item.attachments && item.attachments.length > 0)) {
        allItems.push({ d, key, item });
      }
    });
  }

  const withPriority = allItems.filter(r => r.item.priority);
  const withAttach = allItems.filter(r => r.item.attachments && r.item.attachments.length > 0);
  const allNotes = allItems;

  const btns = [
    { icon: 'ti-notes', label: 'โน้ตทั้งหมด', count: allNotes.length, data: allNotes, title: `บันทึกทั้งหมด ${monthNames[viewMonth]} ${viewYear}` },
    { icon: 'ti-alert-circle', label: 'งานสำคัญ', count: withPriority.length, data: withPriority, title: `งานสำคัญ ${monthNames[viewMonth]} ${viewYear}` },
    { icon: 'ti-paperclip', label: 'ไฟล์แนบ', count: withAttach.length, data: withAttach, title: `ไฟล์แนบ ${monthNames[viewMonth]} ${viewYear}` }
  ];

  btns.forEach(({ icon, label, count, data, title }) => {
    const btn = document.createElement('button');
    btn.className = 'log-modal-btn';
    btn.innerHTML = `<i class="ti ${icon}" aria-hidden="true"></i><span class="btn-label">${label}</span><span class="btn-count">${count} รายการ</span>`;
    btn.addEventListener('click', () => openLogModal(title, data));
    btnWrap.appendChild(btn);
  });
}

function openLogModal(title, rows) {
  document.getElementById('logModalTitle').textContent = title;
  const tbody = document.getElementById('logModalBody');
  tbody.innerHTML = '';

  if (rows.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 4;
    td.className = 'summary-empty';
    td.textContent = 'ไม่มีรายการในหมวดนี้';
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    rows.forEach(({ d, key, item }) => {
      const tr = document.createElement('tr');

      const tdDate = document.createElement('td');
      tdDate.className = 'col-date';
      tdDate.textContent = d;
      tr.appendChild(tdDate);

      const tdTime = document.createElement('td');
      tdTime.className = 'col-time';
      const start = item.start || '00:00';
      const end = item.end || '23:59';
      tdTime.textContent = `${start} - ${end}`;
      tr.appendChild(tdTime);

      const tdNote = document.createElement('td');
      tdNote.className = 'col-note';
      tdNote.textContent = item.text || '(ไม่มีรายละเอียด)';
      if (item.priority) {
        const pInfo = priorityInfo(item.priority);
        if (pInfo) {
          const pill = document.createElement('span');
          pill.className = `priority-pill ${pInfo.cls}`;
          pill.style.marginLeft = '6px';
          pill.innerHTML = `<span class="priority-dot ${pInfo.cls}"></span>${pInfo.label}`;
          tdNote.appendChild(pill);
        }
      }
      tr.appendChild(tdNote);

      const tdExtra = document.createElement('td');
      tdExtra.className = 'col-extra';
      if (item.extra) {
        tdExtra.textContent = item.extra;
      }
      if (item.attachments && item.attachments.length > 0) {
        const attWrap = document.createElement('div');
        attWrap.className = 'log-attachments';
        item.attachments.forEach(att => {
          if (att.type && att.type.startsWith('image/')) {
            const thumb = document.createElement('img');
            thumb.src = att.data;
            thumb.className = 'log-attachment-thumb';
            thumb.alt = att.name || 'attachment';
            attWrap.appendChild(thumb);
          } else {
            const chip = document.createElement('span');
            chip.className = 'log-attachment-chip';
            chip.innerHTML = `<i class="ti ti-paperclip" aria-hidden="true"></i> ${att.name || 'ไฟล์'}`;
            attWrap.appendChild(chip);
          }
        });
        tdExtra.appendChild(attWrap);
      }
      if (!item.extra && !(item.attachments && item.attachments.length > 0)) {
        tdExtra.textContent = '—';
        tdExtra.style.color = 'var(--text-tertiary)';
      }
      tr.appendChild(tdExtra);

      tr.style.cursor = 'pointer';
      tr.addEventListener('click', () => {
        document.getElementById('logModalOverlay').classList.remove('open');
        openDayModal(key, d);
      });

      tbody.appendChild(tr);
    });
  }

  document.getElementById('logModalOverlay').classList.add('open');
}

function renderMonthlyHistory() {
  const tbody = document.getElementById('monthlyHistoryBody');
  tbody.innerHTML = '';

  const monthly = {};
  for (const key in shifts) {
    const parts = key.split('-');
    const y = parseInt(parts[0]);
    const m = parseInt(parts[1]);
    const mk = `${y}-${m}`;
    if (!monthly[mk]) monthly[mk] = { morning: 0, afternoon: 0, year: y, month: m };
    if (shifts[key] === 'morning') monthly[mk].morning++;
    if (shifts[key] === 'afternoon') monthly[mk].afternoon++;
  }

  const keys = Object.keys(monthly).sort((a, b) => {
    const pa = monthly[a], pb = monthly[b];
    if (pa.year !== pb.year) return pb.year - pa.year;
    return pb.month - pa.month;
  });

  if (keys.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.className = 'summary-empty';
    td.textContent = 'ยังไม่มีข้อมูลเวร — คลิกที่วันในปฏิทินเพื่อบันทึก';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  keys.forEach(mk => {
    const info = monthly[mk];
    const total = info.morning + info.afternoon;
    const pay = total * PAY_PER_SHIFT;

    const tr = document.createElement('tr');

    const tdMonth = document.createElement('td');
    tdMonth.textContent = `${monthNames[info.month - 1]} ${info.year}`;
    tr.appendChild(tdMonth);

    const tdMorning = document.createElement('td');
    tdMorning.className = 'num';
    tdMorning.textContent = info.morning;
    tr.appendChild(tdMorning);

    const tdAfternoon = document.createElement('td');
    tdAfternoon.className = 'num';
    tdAfternoon.textContent = info.afternoon;
    tr.appendChild(tdAfternoon);

    const tdTotal = document.createElement('td');
    tdTotal.className = 'num';
    tdTotal.textContent = total;
    tr.appendChild(tdTotal);

    const tdPay = document.createElement('td');
    tdPay.className = 'num pay-cell';
    tdPay.textContent = pay.toLocaleString('th-TH');
    tr.appendChild(tdPay);

    tr.style.cursor = 'pointer';
    tr.addEventListener('click', () => {
      viewYear = info.year;
      viewMonth = info.month - 1;
      renderCalendar();
      renderSummary();
      document.querySelector('.calendar-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    tbody.appendChild(tr);
  });
}

// ---------- Day modal ----------
function openDayModal(key, dayNum) {
  hideDayTooltip();
  activeDayKey = key;

  const holidaysThisYear = getHolidaysForYear(viewYear);
  const mdKey = `${viewMonth + 1}-${dayNum}`;
  const holidayInfo = holidaysThisYear[mdKey];
  const special = specialDays[key];

  const dow = new Date(viewYear, viewMonth, dayNum).getDay();
  document.getElementById('dayModalTitle').textContent =
    `วัน${weekdayFullNames[dow]}ที่ ${dayNum} ${monthNames[viewMonth]} ${viewYear}`;

  const infoBox = document.getElementById('dayModalHolidayInfo');
  infoBox.innerHTML = '';
  if (holidayInfo) {
    infoBox.style.display = 'flex';
    const icon = document.createElement('i');
    icon.setAttribute('aria-hidden', 'true');
    icon.className = holidayInfo.type === 'holiday' ? 'ti ti-flag-3' : 'ti ti-stars';

    const textSpan = document.createElement('span');
    textSpan.className = 'holiday-info-text';
    textSpan.textContent = holidayInfo.name;

    const chevron = document.createElement('i');
    chevron.setAttribute('aria-hidden', 'true');
    chevron.className = 'ti ti-info-circle';

    infoBox.appendChild(icon);
    infoBox.appendChild(textSpan);
    infoBox.appendChild(chevron);
    infoBox.onclick = () => openInfoModal(holidayInfo.name, holidayInfo.desc);
  } else if (special) {
    infoBox.style.display = 'flex';
    const icon = document.createElement('i');
    icon.setAttribute('aria-hidden', 'true');
    icon.className = 'ti ti-flag-3';
    const textSpan = document.createElement('span');
    textSpan.className = 'holiday-info-text';
    textSpan.textContent = special.label;
    infoBox.appendChild(icon);
    infoBox.appendChild(textSpan);
    infoBox.onclick = null;
  } else {
    infoBox.style.display = 'none';
  }

  const shiftButtons = document.querySelectorAll('#shiftOptions .shift-btn');
  const currentShift = shifts[key] || 'none';
  shiftButtons.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.shift === currentShift);
  });

  renderAgendaList(key);

  document.getElementById('dayModalOverlay').classList.add('open');
}

function closeDayModal() {
  document.getElementById('dayModalOverlay').classList.remove('open');
  activeDayKey = null;
  renderCalendar();
  renderSummary();
}

function setShift(shiftValue) {
  if (!activeDayKey) return;
  if (shiftValue === 'none') {
    delete shifts[activeDayKey];
  } else {
    shifts[activeDayKey] = shiftValue;
  }
  saveJSON(STORAGE_KEYS.shifts, shifts);

  const shiftButtons = document.querySelectorAll('#shiftOptions .shift-btn');
  shiftButtons.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.shift === shiftValue);
  });
}

// ---------- Agenda (multi-item notes with time ranges + priority + extra) ----------
function renderAgendaList(key) {
  const list = document.getElementById('agendaList');
  list.innerHTML = '';

  const items = agenda[key] || [];

  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'agenda-empty';
    empty.textContent = 'ยังไม่มีกำหนดการ — กดเพิ่มรายการเพื่อบันทึกโน้ตของวันนี้';
    list.appendChild(empty);
    return;
  }

  const sorted = items.map((item, idx) => ({ ...item, _idx: idx }))
    .sort((a, b) => (a.start || '').localeCompare(b.start || ''));

  sorted.forEach(item => {
    const row = buildAgendaRow(key, item._idx, item);
    list.appendChild(row);
  });
}

function buildAgendaRow(key, idx, item) {
  const row = document.createElement('div');
  row.className = 'agenda-item';

  const fields = document.createElement('div');
  fields.className = 'agenda-item-fields';

  const timeRow = document.createElement('div');
  timeRow.className = 'agenda-time-row';

  const startBtn = document.createElement('button');
  startBtn.type = 'button';
  startBtn.className = 'time-pill-btn' + (item.start ? '' : ' unset');
  startBtn.innerHTML = `<i class="ti ti-clock" aria-hidden="true"></i> ${item.start || 'เวลาเริ่ม'}`;

  const sep = document.createElement('span');
  sep.className = 'agenda-time-sep';
  sep.textContent = 'ถึง';

  const endBtn = document.createElement('button');
  endBtn.type = 'button';
  endBtn.className = 'time-pill-btn' + (item.end ? '' : ' unset');
  endBtn.innerHTML = `<i class="ti ti-clock" aria-hidden="true"></i> ${item.end || 'เวลาสิ้นสุด'}`;

  timeRow.appendChild(startBtn);
  timeRow.appendChild(sep);
  timeRow.appendChild(endBtn);

  const textArea = document.createElement('textarea');
  textArea.rows = 2;
  textArea.placeholder = 'รายละเอียด เช่น ประชุมทีม, ตรวจเยี่ยมผู้ป่วย';
  textArea.value = item.text || '';

  const extraArea = document.createElement('textarea');
  extraArea.rows = 1;
  extraArea.placeholder = 'บันทึกเพิ่มเติม (ไม่บังคับ)';
  extraArea.value = item.extra || '';

  // attachments
  const attachWrap = document.createElement('div');
  attachWrap.className = 'agenda-attach-wrap';

  const attachList = document.createElement('div');
  attachList.className = 'agenda-attach-list';

  const attachBtn = document.createElement('button');
  attachBtn.type = 'button';
  attachBtn.className = 'link-btn';
  attachBtn.innerHTML = '<i class="ti ti-paperclip" aria-hidden="true"></i> แนบไฟล์ (สูงสุด 1.5MB)';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.style.display = 'none';
  fileInput.accept = 'image/*,.pdf,.txt,.doc,.docx,.xls,.xlsx';

  attachBtn.addEventListener('click', () => fileInput.click());

  function renderAttachments() {
    attachList.innerHTML = '';
    (item.attachments || []).forEach((att, attIdx) => {
      const chip = document.createElement('div');
      chip.className = 'agenda-attach-chip';

      if (att.type && att.type.startsWith('image/')) {
        const img = document.createElement('img');
        img.src = att.data;
        img.className = 'agenda-attach-thumb';
        img.alt = att.name || 'attachment';
        chip.appendChild(img);
      } else {
        const icon = document.createElement('i');
        icon.className = 'ti ti-file-text';
        icon.setAttribute('aria-hidden', 'true');
        chip.appendChild(icon);
      }

      const name = document.createElement('span');
      name.textContent = att.name || 'ไฟล์';
      chip.appendChild(name);

      const removeAttBtn = document.createElement('button');
      removeAttBtn.className = 'remove-btn';
      removeAttBtn.setAttribute('aria-label', 'ลบไฟล์แนบ');
      removeAttBtn.innerHTML = '<i class="ti ti-x" aria-hidden="true"></i>';
      removeAttBtn.addEventListener('click', () => {
        item.attachments.splice(attIdx, 1);
        persist();
        renderAttachments();
      });
      chip.appendChild(removeAttBtn);

      attachList.appendChild(chip);
    });
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    if (!file) return;
    const MAX_SIZE = 1.5 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      window.alert('ไฟล์มีขนาดใหญ่เกิน 1.5MB กรุณาเลือกไฟล์ที่เล็กกว่านี้');
      fileInput.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (!item.attachments) item.attachments = [];
      item.attachments.push({ name: file.name, type: file.type, data: reader.result });
      persist();
      renderAttachments();
      fileInput.value = '';
    };
    reader.onerror = () => {
      window.alert('ไม่สามารถอ่านไฟล์นี้ได้');
      fileInput.value = '';
    };
    reader.readAsDataURL(file);
  });

  attachWrap.appendChild(attachBtn);
  attachWrap.appendChild(fileInput);
  attachWrap.appendChild(attachList);
  renderAttachments();

  // priority row
  const priorityRow = document.createElement('div');
  priorityRow.className = 'priority-select-row';

  const noneBtn = document.createElement('button');
  noneBtn.type = 'button';
  noneBtn.className = 'priority-select-btn priority-none' + (!item.priority ? ' active' : '');
  noneBtn.textContent = 'ไม่กำหนด';
  priorityRow.appendChild(noneBtn);

  PRIORITIES.forEach(p => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `priority-select-btn ${p.cls}` + (item.priority === p.key ? ' active' : '');
    btn.innerHTML = `<span class="priority-dot ${p.cls}"></span>${p.label}`;
    btn.addEventListener('click', () => {
      item.priority = p.key;
      persist();
      Array.from(priorityRow.children).forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
    });
    priorityRow.appendChild(btn);
  });

  noneBtn.addEventListener('click', () => {
    delete item.priority;
    persist();
    Array.from(priorityRow.children).forEach(c => c.classList.remove('active'));
    noneBtn.classList.add('active');
  });

  fields.appendChild(timeRow);
  fields.appendChild(textArea);
  fields.appendChild(extraArea);
  fields.appendChild(attachWrap);
  fields.appendChild(priorityRow);

  const removeBtn = document.createElement('button');
  removeBtn.className = 'remove-btn';
  removeBtn.setAttribute('aria-label', 'ลบรายการนี้');
  removeBtn.innerHTML = '<i class="ti ti-trash" aria-hidden="true"></i>';

  function persist() {
    if (!agenda[key]) agenda[key] = [];
    agenda[key][idx] = {
      start: startBtn.dataset.value || '',
      end: endBtn.dataset.value || '',
      text: textArea.value,
      extra: extraArea.value,
      priority: item.priority,
      attachments: item.attachments || []
    };
    saveJSON(STORAGE_KEYS.agenda, agenda);
  }

  startBtn.dataset.value = item.start || '';
  endBtn.dataset.value = item.end || '';

  startBtn.addEventListener('click', () => {
    openTimePicker(startBtn.dataset.value, (val) => {
      startBtn.dataset.value = val || '';
      startBtn.innerHTML = `<i class="ti ti-clock" aria-hidden="true"></i> ${val || 'เวลาเริ่ม'}`;
      startBtn.classList.toggle('unset', !val);
      persist();
    });
  });

  endBtn.addEventListener('click', () => {
    openTimePicker(endBtn.dataset.value, (val) => {
      endBtn.dataset.value = val || '';
      endBtn.innerHTML = `<i class="ti ti-clock" aria-hidden="true"></i> ${val || 'เวลาสิ้นสุด'}`;
      endBtn.classList.toggle('unset', !val);
      persist();
    });
  });

  textArea.addEventListener('input', persist);
  extraArea.addEventListener('input', persist);

  removeBtn.addEventListener('click', () => {
    agenda[key].splice(idx, 1);
    if (agenda[key].length === 0) delete agenda[key];
    saveJSON(STORAGE_KEYS.agenda, agenda);
    renderAgendaList(key);
  });

  row.appendChild(fields);
  row.appendChild(removeBtn);
  return row;
}

function addAgendaItem() {
  if (!activeDayKey) return;
  if (!agenda[activeDayKey]) agenda[activeDayKey] = [];
  agenda[activeDayKey].push({ start: '', end: '', text: '', extra: '', priority: null });
  saveJSON(STORAGE_KEYS.agenda, agenda);
  renderAgendaList(activeDayKey);
}

// ---------- iOS-style infinite scroll wheel time picker ----------
const WHEEL_REPEATS = 9; // odd number, center copy is "true" set

function buildWheel(containerId, count, formatter) {
  const container = document.getElementById(containerId);
  container.innerHTML = '';
  for (let rep = 0; rep < WHEEL_REPEATS; rep++) {
    for (let i = 0; i < count; i++) {
      const item = document.createElement('div');
      item.className = 'time-wheel-item';
      item.textContent = formatter(i);
      item.dataset.value = i;
      item.dataset.index = rep * count + i;
      container.appendChild(item);
    }
  }
}

function getItemHeight() {
  return 44; // matches .time-wheel-item height in CSS
}

function scrollWheelToValue(container, count, value, smooth) {
  const itemH = getItemHeight();
  const centerRepIndex = Math.floor(WHEEL_REPEATS / 2);
  const targetIndex = centerRepIndex * count + value;
  container.scrollTo({ top: targetIndex * itemH, behavior: smooth ? 'smooth' : 'auto' });
}

function setupInfiniteWheel(containerId, count, formatter, onChange) {
  const container = document.getElementById(containerId);
  buildWheel(containerId, count, formatter);

  const itemH = getItemHeight();
  const centerRepIndex = Math.floor(WHEEL_REPEATS / 2);

  let settleTimer = null;
  let rafId = null;
  let lastActiveIndex = -1;

  function applyActive(clampedIdx) {
    if (clampedIdx === lastActiveIndex) return;
    const children = container.children;
    // Remove old classes
    for (let i = Math.max(0, lastActiveIndex - 2); i <= Math.min(children.length - 1, lastActiveIndex + 2); i++) {
      if (children[i]) children[i].classList.remove('active', 'near');
    }
    // Add new classes: active + near (±1 and ±2 items)
    if (children[clampedIdx]) children[clampedIdx].classList.add('active');
    if (children[clampedIdx - 1]) children[clampedIdx - 1].classList.add('near');
    if (children[clampedIdx + 1]) children[clampedIdx + 1].classList.add('near');
    lastActiveIndex = clampedIdx;
  }

  function currentCenterIndex() {
    // index of the item whose center is closest to the container's center
    const idx = Math.round(container.scrollTop / itemH);
    return Math.max(0, Math.min(container.children.length - 1, idx));
  }

  function updateActiveAndValue(notify) {
    const clamped = currentCenterIndex();
    applyActive(clamped);
    if (notify) {
      const value = ((clamped % count) + count) % count;
      if (onChange) onChange(value);
    }
    return clamped;
  }

  function pollWhileScrolling() {
    updateActiveAndValue(true);
    rafId = requestAnimationFrame(pollWhileScrolling);
  }

  container.addEventListener('scroll', () => {
    clearTimeout(settleTimer);
    if (rafId === null) {
      rafId = requestAnimationFrame(pollWhileScrolling);
    }
    settleTimer = setTimeout(() => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      // snap to nearest item exactly
      const idx = currentCenterIndex();
      container.scrollTo({ top: idx * itemH, behavior: 'smooth' });
      updateActiveAndValue(true);

      // if scrolled too far from center block, silently re-center to avoid running out of range
      const distFromCenterBlock = Math.abs(idx - centerRepIndex * count);
      if (distFromCenterBlock > count * 2) {
        const value = ((idx % count) + count) % count;
        requestAnimationFrame(() => {
          scrollWheelToValue(container, count, value, false);
          updateActiveAndValue(true);
        });
      }
    }, 120);
  }, { passive: true });

  // click an item to scroll it to center
  Array.from(container.children).forEach((child, i) => {
    child.addEventListener('click', () => {
      container.scrollTo({ top: i * itemH, behavior: 'smooth' });
    });
  });

  return {
    setValue: (value, smooth) => {
      scrollWheelToValue(container, count, value, smooth);
      // double rAF ensures scrollTop has actually updated before we read it
      requestAnimationFrame(() => requestAnimationFrame(() => updateActiveAndValue(false)));
    }
  };
}

let hourWheelCtrl = null;
let minuteWheelCtrl = null;

function openTimePicker(currentValue, onConfirm) {
  timePickerTarget = onConfirm;

  let h = 0, m = 0;
  if (currentValue && /^\d{2}:\d{2}$/.test(currentValue)) {
    [h, m] = currentValue.split(':').map(Number);
  } else {
    const now = getThailandNow();
    h = now.getHours();
    m = Math.round(now.getMinutes() / 5) * 5 % 60;
  }

  timePickerHour = h;
  timePickerMinute = m;

  hourWheelCtrl = setupInfiniteWheel('hourWheel', 24, (i) => pad2(i), (val) => { timePickerHour = val; });
  minuteWheelCtrl = setupInfiniteWheel('minuteWheel', 60, (i) => pad2(i), (val) => { timePickerMinute = val; });

  document.getElementById('timePickerOverlay').classList.add('open');

  requestAnimationFrame(() => {
    hourWheelCtrl.setValue(h, false);
    minuteWheelCtrl.setValue(m, false);
  });
}

function closeTimePicker() {
  document.getElementById('timePickerOverlay').classList.remove('open');
  timePickerTarget = null;
}

function confirmTimePicker() {
  const val = `${pad2(timePickerHour)}:${pad2(timePickerMinute)}`;
  if (timePickerTarget) timePickerTarget(val);
  closeTimePicker();
}

function clearTimePicker() {
  if (timePickerTarget) timePickerTarget('');
  closeTimePicker();
}

// ---------- Holiday info modal ----------
function openInfoModal(title, desc) {
  document.getElementById('infoModalTitle').textContent = title;
  document.getElementById('infoModalBody').textContent = desc || 'ไม่มีข้อมูลเพิ่มเติมสำหรับวันนี้';
  document.getElementById('infoModalOverlay').classList.add('open');
}

function closeInfoModal() {
  document.getElementById('infoModalOverlay').classList.remove('open');
}

// ---------- Special day modal (FAB) ----------
let selectedSpecialColor = SPECIAL_DAY_COLORS[0].key;

function buildSpecialColorSwatches() {
  const row = document.getElementById('specialColorRow');
  row.innerHTML = '';
  SPECIAL_DAY_COLORS.forEach(c => {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'color-swatch' + (c.key === selectedSpecialColor ? ' active' : '');
    swatch.style.background = currentThemeIsDark() ? c.hexDark : c.hex;
    swatch.setAttribute('aria-label', c.key);
    swatch.addEventListener('click', () => {
      selectedSpecialColor = c.key;
      Array.from(row.children).forEach(s => s.classList.remove('active'));
      swatch.classList.add('active');
    });
    row.appendChild(swatch);
  });
}

function openSpecialDayModal() {
  buildSpecialColorSwatches();
  renderSpecialDayList();
  document.getElementById('specialDayOverlay').classList.add('open');
}

function closeSpecialDayModal() {
  document.getElementById('specialDayOverlay').classList.remove('open');
  document.getElementById('specialDate').value = '';
  document.getElementById('specialDate').value = '';
  document.getElementById('specialLabel').value = '';
}

function saveSpecialDay() {
  const dateInput = document.getElementById('specialDate');
  const labelInput = document.getElementById('specialLabel');

  if (!dateInput.value || !labelInput.value.trim()) {
    dateInput.style.borderColor = 'var(--priority-red)';
    setTimeout(() => { dateInput.style.borderColor = ''; }, 1500);
    return;
  }

  const [y, m, d] = dateInput.value.split('-').map(Number);
  const key = `${y}-${m}-${d}`;
  specialDays[key] = { label: labelInput.value.trim(), color: selectedSpecialColor };
  saveJSON(STORAGE_KEYS.specialDays, specialDays);

  dateInput.value = '';
  labelInput.value = '';

  renderSpecialDayList();
  renderCalendar();
}

function renderSpecialDayList() {
  const list = document.getElementById('specialDayList');
  list.innerHTML = '';

  const keys = Object.keys(specialDays).sort((a, b) => {
    const [ay, am, ad] = a.split('-').map(Number);
    const [by, bm, bd] = b.split('-').map(Number);
    if (ay !== by) return ay - by;
    if (am !== bm) return am - bm;
    return ad - bd;
  });

  if (keys.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'custom-holiday-empty';
    empty.textContent = 'ยังไม่มีวันพิเศษที่กำหนดเอง';
    list.appendChild(empty);
    return;
  }

  keys.forEach(key => {
    const [y, m, d] = key.split('-').map(Number);
    const entry = specialDays[key];
    const row = document.createElement('div');
    row.className = 'custom-holiday-row';

    const label = document.createElement('span');
    const dot = document.createElement('span');
    dot.className = 'holiday-color-dot';
    dot.style.background = getSpecialColorHex(entry.color);
    label.appendChild(dot);

    const dateLabel = document.createElement('span');
    dateLabel.className = 'date-label';
    dateLabel.textContent = `${d} ${monthNames[m - 1]} ${y}`;
    label.appendChild(dateLabel);
    label.appendChild(document.createTextNode(entry.label));

    const removeBtn = document.createElement('button');
    removeBtn.className = 'remove-btn';
    removeBtn.setAttribute('aria-label', 'ลบวันพิเศษนี้');
    removeBtn.innerHTML = '<i class="ti ti-x" aria-hidden="true"></i>';
    removeBtn.addEventListener('click', () => {
      delete specialDays[key];
      saveJSON(STORAGE_KEYS.specialDays, specialDays);
      renderCalendar();
      renderSpecialDayList();
    });

    row.appendChild(label);
    row.appendChild(removeBtn);
    list.appendChild(row);
  });
}

// ---------- Clear month data ----------
function clearMonthData() {
  const monthLabelText = `${monthNames[viewMonth]} ${viewYear}`;
  const confirmed = window.confirm(`ล้างข้อมูลทั้งหมดของเดือน ${monthLabelText}?\n(เวร โน้ต และวันพิเศษที่อยู่ในเดือนนี้จะถูกลบ ไม่สามารถย้อนกลับได้)`);
  if (!confirmed) return;

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  for (let d = 1; d <= daysInMonth; d++) {
    const key = dayKey(viewYear, viewMonth, d);
    delete shifts[key];
    delete agenda[key];
    delete specialDays[key];
  }

  saveJSON(STORAGE_KEYS.shifts, shifts);
  saveJSON(STORAGE_KEYS.agenda, agenda);
  saveJSON(STORAGE_KEYS.specialDays, specialDays);

  renderCalendar();
  renderSummary();
}

// ---------- Search ----------
function performSearch(query) {
  const results = document.getElementById('searchResults');
  results.innerHTML = '';

  const q = query.trim().toLowerCase();
  if (!q) {
    return;
  }

  const matches = [];

  // search agenda
  for (const key in agenda) {
    (agenda[key] || []).forEach(item => {
      const haystack = `${item.text || ''} ${item.extra || ''}`.toLowerCase();
      if (haystack.includes(q)) {
        matches.push({ key, type: 'agenda', item });
      }
    });
  }

  // search special days
  for (const key in specialDays) {
    const entry = specialDays[key];
    if (entry.label.toLowerCase().includes(q)) {
      matches.push({ key, type: 'special', item: entry });
    }
  }

  // search holidays across a few years around current view
  for (let y = viewYear - 1; y <= viewYear + 1; y++) {
    const hol = getHolidaysForYear(y);
    for (const md in hol) {
      const info = hol[md];
      if (info.name.toLowerCase().includes(q)) {
        const [m, d] = md.split('-').map(Number);
        matches.push({ key: `${y}-${m}-${d}`, type: 'holiday', item: info });
      }
    }
  }

  matches.sort((a, b) => {
    const [ay, am, ad] = a.key.split('-').map(Number);
    const [by, bm, bd] = b.key.split('-').map(Number);
    if (ay !== by) return ay - by;
    if (am !== bm) return am - bm;
    return ad - bd;
  });

  if (matches.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'search-empty';
    empty.textContent = 'ไม่พบผลลัพธ์';
    results.appendChild(empty);
    return;
  }

  matches.slice(0, 30).forEach(match => {
    const [y, m, d] = match.key.split('-').map(Number);
    const row = document.createElement('div');
    row.className = 'search-result-item';

    const dateLine = document.createElement('span');
    dateLine.className = 'search-result-date';
    dateLine.textContent = `${d} ${monthNames[m - 1]} ${y}`;
    row.appendChild(dateLine);

    const detail = document.createElement('span');
    if (match.type === 'agenda') {
      detail.textContent = match.item.text || '(ไม่มีรายละเอียด)';
    } else if (match.type === 'special') {
      detail.textContent = `🏳 ${match.item.label}`;
    } else {
      detail.textContent = match.item.name;
    }
    row.appendChild(detail);

    row.addEventListener('click', () => {
      viewYear = y;
      viewMonth = m - 1;
      renderCalendar();
      renderSummary();
      closeSearchModal();
      document.querySelector('.calendar-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    results.appendChild(row);
  });
}

function openSearchModal() {
  document.getElementById('searchOverlay').classList.add('open');
  document.getElementById('searchInput').value = '';
  document.getElementById('searchResults').innerHTML = '';
  setTimeout(() => document.getElementById('searchInput').focus(), 50);
}

function closeSearchModal() {
  document.getElementById('searchOverlay').classList.remove('open');
}

// ---------- Help modal ----------
function openHelpModal() {
  document.getElementById('helpOverlay').classList.add('open');
}

function closeHelpModal() {
  document.getElementById('helpOverlay').classList.remove('open');
}

// ---------- Navigation ----------
function goPrevMonth() {
  viewMonth--;
  if (viewMonth < 0) { viewMonth = 11; viewYear--; }
  renderCalendar();
  renderSummary();
}

function goNextMonth() {
  viewMonth++;
  if (viewMonth > 11) { viewMonth = 0; viewYear++; }
  renderCalendar();
  renderSummary();
}

function goToday() {
  viewYear = today.getFullYear();
  viewMonth = today.getMonth();
  renderCalendar();
  renderSummary();
}

// ---------- Init ----------
function init() {
  initTheme();
  renderWeekdayRow();
  renderCalendar();
  renderSummary();

  updateClock();
  setInterval(updateClock, 1000);
  initWeather();
  setInterval(() => {
    if (userLocation) fetchWeather(userLocation.lat, userLocation.lon);
  }, 15 * 60 * 1000);

  document.getElementById('themeToggle').addEventListener('click', () => {
    clearCssVarCache();
    toggleTheme();
  });
  document.getElementById('prevMonth').addEventListener('click', goPrevMonth);
  document.getElementById('nextMonth').addEventListener('click', goNextMonth);
  document.getElementById('todayBtn').addEventListener('click', goToday);

  document.getElementById('closeDayModal').addEventListener('click', closeDayModal);
  document.getElementById('dayModalOverlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeDayModal();
  });

  document.getElementById('closeInfoModal').addEventListener('click', closeInfoModal);
  document.getElementById('infoModalOverlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeInfoModal();
  });

  document.getElementById('closeTimePicker').addEventListener('click', closeTimePicker);
  document.getElementById('timePickerOverlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeTimePicker();
  });
  document.getElementById('confirmTimeBtn').addEventListener('click', confirmTimePicker);
  document.getElementById('clearTimeBtn').addEventListener('click', clearTimePicker);

  document.querySelectorAll('#shiftOptions .shift-btn').forEach(btn => {
    btn.addEventListener('click', () => setShift(btn.dataset.shift));
  });

  document.getElementById('addAgendaItem').addEventListener('click', addAgendaItem);

  // FAB / special day modal
  document.getElementById('addSpecialDayFab').addEventListener('click', () => openSpecialDayModal());
  document.getElementById('closeSpecialDay').addEventListener('click', closeSpecialDayModal);
  document.getElementById('specialDayOverlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeSpecialDayModal();
  });
  document.getElementById('saveSpecialDay').addEventListener('click', saveSpecialDay);

  // search
  document.getElementById('searchBtn').addEventListener('click', openSearchModal);
  document.getElementById('closeSearch').addEventListener('click', closeSearchModal);
  document.getElementById('searchOverlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeSearchModal();
  });
  document.getElementById('searchInput').addEventListener('input', (e) => performSearch(e.target.value));

  // help
  document.getElementById('helpBtn').addEventListener('click', openHelpModal);
  document.getElementById('closeHelp').addEventListener('click', closeHelpModal);
  document.getElementById('helpOverlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeHelpModal();
  });

  // clear month
  document.getElementById('clearMonthBtn').addEventListener('click', clearMonthData);

  // weather click -> open modal
  const weatherItem = document.getElementById('weatherItem');
  weatherItem.style.cursor = 'pointer';
  weatherItem.addEventListener('click', openWeatherModal);
  weatherItem.addEventListener('touchend', (e) => { e.preventDefault(); openWeatherModal(); });

  document.getElementById('closeWeatherModal').addEventListener('click', () => {
    document.getElementById('weatherModalOverlay').classList.remove('open');
  });
  document.getElementById('weatherModalOverlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) document.getElementById('weatherModalOverlay').classList.remove('open');
  });

  // Log modal
  document.getElementById('closeLogModal').addEventListener('click', () => {
    document.getElementById('logModalOverlay').classList.remove('open');
  });
  document.getElementById('logModalOverlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) document.getElementById('logModalOverlay').classList.remove('open');
  });

  // date input is a direct native input — no wiring needed

  // Escape key closes modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeInfoModal();
      closeDayModal();
      closeTimePicker();
      closeSpecialDayModal();
      closeSearchModal();
      closeHelpModal();
      document.getElementById('logModalOverlay').classList.remove('open');
      document.getElementById('weatherModalOverlay').classList.remove('open');
    }
  });
}

document.addEventListener('DOMContentLoaded', init);
