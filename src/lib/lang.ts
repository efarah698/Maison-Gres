import { useSyncExternalStore } from 'react'
import type { Team } from './types'

/** Language of the staff page. Chosen on each phone, English first. */
export type Lang = 'ar' | 'en'
const KEY = 'mg-staff-lang'
const subs = new Set<() => void>()
const read = (): Lang => { try { return localStorage.getItem(KEY) === 'ar' ? 'ar' : 'en' } catch { return 'en' } }
let current = read()
export const setLang = (l: Lang) => { current = l; try { localStorage.setItem(KEY, l) } catch { /* private mode */ } subs.forEach(f => f()) }
export const useLang = () => [useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb) } }, () => current), setLang] as const

const en = {
  tasks: 'Tasks', account: 'Account', hello: 'Hello', left: (n: number) => n === 0 ? 'All done for today' : `${n} left`,
  site: 'Resort', late: 'Late', since: 'since', photo: 'Photo needed', done: 'Done', problem: 'Problem', report: 'Report a problem', markDone: 'Mark as done',
  takePhoto: 'Take a photo', retake: 'Take it again', addPhoto: 'Add a photo (optional)', level: 'Level, 0 to 100%', note: 'Note (optional)', whatsWrong: 'What is the problem?',
  yourName: 'Your name', send: 'Send', sending: 'Sending…', cancel: 'Cancel', saved: 'Saved', empty: 'Nothing to do right now.', noTeam: 'You are not in a team yet. Ask the manager.',
  finished: 'Finished', today: 'Guests today', arriving: 'Arriving', leaving: 'Leaving', staying: 'Staying', guests: (n: number) => `${n} guest${n === 1 ? '' : 's'}`,
  breakfast: 'Breakfast', noBreakfast: 'No breakfast', thisMorning: 'Breakfast this morning', tomorrow: 'Breakfast tomorrow', fed: (g: number, u: number) => g === 0 ? 'none' : `${g} guest${g === 1 ? '' : 's'}, ${u} unit${u === 1 ? '' : 's'}`, needPhoto: 'Take the photo first.', needLevel: 'Write the level, from 0 to 100.', needNote: 'Describe the problem.', needName: 'Write your name first.', badPhoto: 'This photo could not be read. Take it again.',
  redo: 'Do again', toCheck: 'To check', toCheckHint: 'The team finished. Look at the work, then approve it.', check: 'Check', approve: 'Approve', ownWork: 'You did this work yourself. Someone else must check it.', approved: 'Approved', approvedBy: 'Approved by', waitingCheck: 'Waiting for the second check',
  notGood: 'Not good', whyNot: 'What is not good?', sendBack: 'Send back to the team', sentBack: 'Sent back', doneBy: 'Done by', photoGone: 'The photo is no longer available.', openPhoto: 'Photo',
  problems: 'Problems', noProblems: 'No open problems.', newProblem: 'Report a problem', where: 'Where?', wholeResort: 'Resort, no specific place', otherPlace: 'Another place…', placeName: 'Name of the place',
  open: 'Open', solved: 'Solved, to check', fixed: 'Fixed', reportedBy: 'Reported by', solvedBy: 'Solved by', checkedBy: 'Checked by', markSolved: 'Mark as solved', whatDone: 'What did you do? (optional)', fixedOk: 'Yes, it is fixed', notFixed: 'Not fixed', stillOpen: 'Not fixed yet',
  toPay: 'Left to pay', paid: 'Nothing left to pay', collected: 'Collected, waiting for the manager', takeMoney: 'I took the payment', amount: 'Amount received', badAmount: 'Check the amount.', moneyHint: 'Give the money to the manager. They get an alert now, record it and check the guest in.',
  served: 'Served', notServed: 'Not served', yes: 'Yes', no: 'No', change: 'Change', fromTomorrow: 'from tomorrow', whyNotServed: 'Why not? (optional)', unitNotes: 'Notes per unit',
  extraBeds: (n: number) => n === 0 ? 'No extra bed' : `${n} extra bed${n === 1 ? '' : 's'}`,
  accounting: 'Accounting', expenses: 'Expenses', business: 'For which business?', needBusiness: 'Choose Maison Gres or Orea.', needReceipt: 'Take a photo of the bill first.', stockOf: { reception: 'Reception stock', kitchen: 'Kitchen stock' }, stock: 'Stock', laundry: 'Laundry', income: 'Income', expense: 'Expense', addIncome: '+ Income', addExpense: '+ Add a bill', category: 'Category', choose: 'Choose…', money: 'Amount', date: 'Date', receipt: 'Photo of the bill', noEntries: 'Nothing recorded in this period.',
  kitchenOnly: 'Everything that was paid: kitchen, maintenance, electricity and other services. The manager sees it too.', addedBy: 'Added by', cancelEntry: 'Cancel this entry', cancelled: 'Cancelled', whyCancel: 'Why is it wrong?', badCategory: 'Choose a category.', badQty: 'Check the quantity.', other: 'Other',
  bought: 'Bought', used: 'Used', count: 'Count', inStock: 'in stock', low: 'Low', minimum: 'minimum', counted: 'counted', notCounted: 'not counted yet', search: 'Search…', lowOnly: (n: number) => `Running low (${n})`, quantity: 'How many?', realQty: 'How many are really there?', history: 'History', noMoves: 'Nothing recorded yet.', noItems: 'No items.', noHistory: 'Nothing yet.',
  sendLaundry: '+ Send laundry', outNow: 'Being washed', outSince: (d: number) => d === 0 ? 'sent today' : d === 1 ? 'sent yesterday' : `sent ${d} days ago`, nothingOut: 'No laundry is out.', allBack: 'Everything came back', back: 'Back', missing: 'Missing', fromUnit: 'From which unit?', severalUnits: 'Several units or other',
  countBack: 'Count what came back', closeMissing: 'Nothing more is coming: the rest is missing', found: 'Found', sentCol: 'Sent', sentBy: 'Sent by', receivedBy: 'Received by', ofSent: (n: number) => `of ${n}`, cancelLaundry: 'Cancel, entered by mistake', writeQty: 'Write how many pieces.',
  washing: 'Washing', linenStock: 'Laundry stock', countAll: 'Count everything', linenDue: 'Time to count the laundry stock', linenFirst: 'The laundry stock was never counted', linenHint: 'Every 3 months: count all sheets and towels, in the units and in the store.', nextCount: 'Next count', atLaundry: (n: number) => `${n} at the laundry`, inUnits: 'In the units', inStore: 'In the store, clean or dirty', atLaundryCol: 'At the laundry (added by the app)', countAllItems: 'Count every item. Write 0 if there is none.', keptDraft: 'Your numbers stay on this phone until you send them.', total: 'Total', diff: 'Difference', firstCount: 'first count', pastCounts: 'Past counts', nothingMissing: 'Nothing missing', nMissing: (n: number) => `${n} missing`, boughtOrGone: 'Bought or thrown away', thrown: 'Thrown away', item: 'Item', cancelCount: 'Cancel this count', unitsCol: 'Units', storeCol: 'Store', laundryCol: 'Laundry',
}
const ar: typeof en = {
  tasks: 'المهام', account: 'الحساب', hello: 'مرحبا', left: n => n === 0 ? 'خلصت كل مهام اليوم' : `باقي ${n}`,
  site: 'المنتجع', late: 'متأخرة', since: 'من', photo: 'مطلوب صورة', done: 'تمّ', problem: 'مشكلة', report: 'التبليغ عن مشكلة', markDone: 'تمّت المهمة',
  takePhoto: 'التقاط صورة', retake: 'إعادة التصوير', addPhoto: 'إضافة صورة (اختياري)', level: 'المستوى من 0 إلى 100%', note: 'ملاحظة (اختياري)', whatsWrong: 'ما هي المشكلة؟',
  yourName: 'اسمك', send: 'إرسال', sending: 'جاري الإرسال…', cancel: 'إلغاء', saved: 'تمّ الحفظ', empty: 'لا مهام الآن.', noTeam: 'لم تتم إضافتك إلى فريق بعد. اسأل المدير.',
  finished: 'المنجزة', today: 'ضيوف اليوم', arriving: 'وصول', leaving: 'مغادرة', staying: 'مقيمون', guests: n => n === 1 ? 'ضيف واحد' : n === 2 ? 'ضيفان' : n <= 10 ? `${n} ضيوف` : `${n} ضيفاً`,
  breakfast: 'فطور', noBreakfast: 'بدون فطور', thisMorning: 'فطور هذا الصباح', tomorrow: 'فطور الغد', fed: (g, u) => g === 0 ? 'لا يوجد' : `الضيوف: ${g}، الوحدات: ${u}`, needPhoto: 'التقط الصورة أولاً.', needLevel: 'اكتب المستوى من 0 إلى 100.', needNote: 'اكتب ما هي المشكلة.', needName: 'اكتب اسمك أولاً.', badPhoto: 'تعذّرت قراءة الصورة. أعد التصوير.',
  redo: 'إعادة', toCheck: 'بانتظار الفحص', toCheckHint: 'الفريق أنهى العمل. افحصه ثم وافق عليه.', check: 'فحص', approve: 'موافقة', ownWork: 'أنت قمت بهذا العمل. يجب أن يفحصه شخص آخر.', approved: 'تمّت الموافقة', approvedBy: 'وافق عليه', waitingCheck: 'بانتظار الفحص الثاني',
  notGood: 'غير جيد', whyNot: 'ما الذي ليس جيداً؟', sendBack: 'إعادة إلى الفريق', sentBack: 'أُعيدت إلى الفريق', doneBy: 'أنجزها', photoGone: 'الصورة لم تعد متوفرة.', openPhoto: 'صورة',
  problems: 'المشاكل', noProblems: 'لا مشاكل مفتوحة.', newProblem: 'التبليغ عن مشكلة', where: 'أين؟', wholeResort: 'المنتجع، بدون مكان محدد', otherPlace: 'مكان آخر…', placeName: 'اسم المكان',
  open: 'مفتوحة', solved: 'حُلّت، بانتظار الفحص', fixed: 'تمّ الإصلاح', reportedBy: 'بلّغ عنها', solvedBy: 'حلّها', checkedBy: 'فحصها', markSolved: 'تمّ الحل', whatDone: 'ماذا فعلت؟ (اختياري)', fixedOk: 'نعم، تمّ الإصلاح', notFixed: 'لم تُصلَح', stillOpen: 'لم تُصلَح بعد',
  toPay: 'الباقي للدفع', paid: 'لا شيء باقٍ للدفع', collected: 'تمّ القبض، بانتظار المدير', takeMoney: 'قبضت المبلغ', amount: 'المبلغ المقبوض', badAmount: 'تأكّد من المبلغ.', moneyHint: 'سلّم المبلغ إلى المدير. يصله تنبيه الآن، فيسجّل الدفعة ويُدخل الضيف.',
  served: 'قُدّم', notServed: 'لم يُقدَّم', yes: 'نعم', no: 'لا', change: 'تغيير', fromTomorrow: 'من الغد', whyNotServed: 'لماذا؟ (اختياري)', unitNotes: 'ملاحظات الوحدات',
  extraBeds: n => n === 0 ? 'بدون سرير إضافي' : `أسرّة إضافية: ${n}`,
  accounting: 'الحسابات', expenses: 'المصاريف', business: 'لأي مؤسسة؟', needBusiness: 'اختر Maison Gres أو Orea.', needReceipt: 'صوّر الفاتورة أولاً.', stockOf: { reception: 'مخزون الاستقبال', kitchen: 'مخزون المطبخ' }, stock: 'المخزون', laundry: 'الغسيل', income: 'مدخول', expense: 'مصروف', addIncome: '+ مدخول', addExpense: '+ إضافة فاتورة', category: 'الفئة', choose: 'اختر…', money: 'المبلغ', date: 'التاريخ', receipt: 'صورة الفاتورة', noEntries: 'لا شيء مسجّل في هذه الفترة.',
  kitchenOnly: 'كل ما دُفع: المطبخ والصيانة والكهرباء وباقي الخدمات. المدير يراه أيضاً.', addedBy: 'أضافها', cancelEntry: 'إلغاء هذا القيد', cancelled: 'ملغى', whyCancel: 'ما الخطأ؟', badCategory: 'اختر الفئة.', badQty: 'تأكّد من الكمية.', other: 'غير ذلك',
  bought: 'شراء', used: 'استهلاك', count: 'جرد', inStock: 'متوفر', low: 'قليل', minimum: 'الحد الأدنى', counted: 'آخر جرد', notCounted: 'لم يُجرد بعد', search: 'بحث…', lowOnly: n => `أوشك على النفاد (${n})`, quantity: 'كم الكمية؟', realQty: 'كم الموجود فعلاً؟', history: 'السجل', noMoves: 'لا شيء مسجّل بعد.', noItems: 'لا أصناف.', noHistory: 'لا شيء بعد.',
  sendLaundry: '+ إرسال غسيل', outNow: 'قيد الغسيل', outSince: d => d === 0 ? 'أُرسل اليوم' : d === 1 ? 'أُرسل أمس' : `أُرسل منذ ${d} أيام`, nothingOut: 'لا غسيل في الخارج.', allBack: 'عاد كل شيء', back: 'عاد', missing: 'ناقص', fromUnit: 'من أي وحدة؟', severalUnits: 'عدة وحدات أو غير ذلك',
  countBack: 'عُدّ ما عاد', closeMissing: 'لن يعود شيء آخر: الباقي ناقص', found: 'وُجد', sentCol: 'أُرسل', sentBy: 'أرسله', receivedBy: 'استلمه', ofSent: n => `من ${n}`, cancelLaundry: 'إلغاء، أُدخل بالخطأ', writeQty: 'اكتب عدد القطع.',
  washing: 'الغسيل', linenStock: 'مخزون الشراشف والمناشف', countAll: 'جرد كامل', linenDue: 'حان وقت جرد الشراشف والمناشف', linenFirst: 'لم يتم جرد الشراشف والمناشف بعد', linenHint: 'كل 3 أشهر: عُدّ كل الشراشف والمناشف، في الوحدات وفي المخزن.', nextCount: 'الجرد القادم', atLaundry: n => `${n} في الغسيل`, inUnits: 'في الوحدات', inStore: 'في المخزن، نظيف أو وسخ', atLaundryCol: 'في الغسيل (يضيفه التطبيق)', countAllItems: 'عُدّ كل الأصناف. اكتب 0 إذا لم يوجد.', keptDraft: 'تبقى أرقامك على هذا الهاتف حتى ترسلها.', total: 'المجموع', diff: 'الفرق', firstCount: 'أول جرد', pastCounts: 'الجردات السابقة', nothingMissing: 'لا شيء ناقص', nMissing: n => `${n} ناقص`, boughtOrGone: 'شراء أو تلف', thrown: 'تلف ورُمي', item: 'الصنف', cancelCount: 'إلغاء هذا الجرد', unitsCol: 'الوحدات', storeCol: 'المخزن', laundryCol: 'الغسيل',
}
export const L = { en, ar }
export const TEAM_NAME: Record<Lang, Record<Team, string>> = {
  en: { housekeeping: 'Cleaning', maintenance: 'Maintenance', reception: 'Reception', kitchen: 'Kitchen' },
  ar: { housekeeping: 'التنظيف', maintenance: 'الصيانة', reception: 'الاستقبال', kitchen: 'المطبخ' },
}
