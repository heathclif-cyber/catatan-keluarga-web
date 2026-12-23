// Tanggal lokal disimpan sebagai nomor hari sejak 1 Januari 1970, dan bulan sebagai
// tahun * 12 + bulan. Keduanya angka biasa, jadi mudah dibandingkan dan tidak terpengaruh jam.

const DAY = 86_400_000;

export const dayOf = (year, month, date) => Math.round(Date.UTC(year, month, date) / DAY);
export const dayFromMillis = (millis) => {
  const at = new Date(millis);
  return dayOf(at.getFullYear(), at.getMonth(), at.getDate());
};
export const today = () => dayFromMillis(Date.now());

export const parts = (day) => {
  const at = new Date(day * DAY);
  return { year: at.getUTCFullYear(), month: at.getUTCMonth(), date: at.getUTCDate(), weekday: at.getUTCDay() };
};

/** Tengah malam waktu setempat. */
export const startMillis = (day) => {
  const { year, month, date } = parts(day);
  return new Date(year, month, date).getTime();
};

/** Tanggal [day] dengan jam yang sama seperti [millis]. */
export const moveToDay = (millis, day) => {
  const { year, month, date } = parts(day);
  const at = new Date(millis);
  return new Date(year, month, date, at.getHours(), at.getMinutes(), at.getSeconds(), at.getMilliseconds()).getTime();
};

export const toIso = (day) => new Date(day * DAY).toISOString().slice(0, 10);
export const fromIso = (text) => {
  const [year, month, date] = text.split('-').map(Number);
  return dayOf(year, month - 1, date);
};

export const monthOf = (day) => {
  const { year, month } = parts(day);
  return year * 12 + month;
};

/** Tanggal 31 jatuh di hari terakhir untuk bulan yang lebih pendek. */
export const dayInMonth = (month, date) => {
  const year = Math.floor(month / 12);
  const last = parts(dayOf(year, (month % 12) + 1, 0)).date;
  return dayOf(year, month % 12, Math.min(date, last));
};

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const WEEKDAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export const monthName = (month) => MONTHS[month % 12];
export const monthShort = (month) => SHORT[month % 12];
export const monthLabel = (month) => `${monthName(month)} ${Math.floor(month / 12)}`;
export const dayMonth = (day) => `${parts(day).date} ${MONTHS[parts(day).month]}`;
export const fullLabel = (day) => `${dayMonth(day)} ${parts(day).year}`;
export const dayLabel = (day, now = today()) => {
  if (day === now) return 'Hari ini';
  if (day === now - 1) return 'Kemarin';
  return parts(day).year === parts(now).year ? `${WEEKDAYS[parts(day).weekday]}, ${dayMonth(day)}` : fullLabel(day);
};
export const clock = (millis) => {
  const at = new Date(millis);
  const two = (value) => String(value).padStart(2, '0');
  return `${dayLabel(dayFromMillis(millis))} pukul ${two(at.getHours())}.${two(at.getMinutes())}`;
};

/** Satu periode hitungan, dari tanggal gajian sampai sehari sebelum gajian berikutnya. */
export class PayPeriod {
  constructor(month, payday) {
    this.month = month;
    this.payday = payday;
    this.start = dayInMonth(month, payday);
    /** Hari gajian berikutnya; tidak termasuk periode ini. */
    this.until = dayInMonth(month + 1, payday);
    this.lastDay = this.until - 1;
    this.days = this.until - this.start;
    this.isCalendarMonth = payday === 1;
  }

  static of(day, payday) {
    const period = new PayPeriod(monthOf(day), payday);
    return day < period.start ? period.plus(-1) : period;
  }

  plus(periods) { return new PayPeriod(this.month + periods, this.payday); }
  /** Hari pertama periode bernomor 1. */
  numberOf(day) { return day - this.start + 1; }
  dayAt(number) { return this.start + number - 1; }

  get name() {
    const short = (day) => `${parts(day).date} ${SHORT[parts(day).month]}`;
    return this.isCalendarMonth ? monthName(this.month) : `${short(this.start)} \u2013 ${short(this.lastDay)}`;
  }
  get label() { return this.isCalendarMonth ? monthLabel(this.month) : `${this.name} ${parts(this.lastDay).year}`; }
  get shortName() {
    return this.isCalendarMonth ? monthShort(this.month) : `${parts(this.start).date}/${parts(this.start).month + 1}`;
  }
  get unit() { return this.isCalendarMonth ? 'bulan' : 'periode'; }
}
