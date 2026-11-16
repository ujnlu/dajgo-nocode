// Synthetic engineering fixtures, independent of evaluation questions.
export const vectorRecords = {
  short: { title: 'Short record', fields: [['Name', 'Ada'], ['Total', '12'], ['Imported', 'first\u0085second\b\v']] },
  'long-record': {
    title: 'Long record diagnostic',
    fields: Array.from({ length: 100 }, (_, i) => [`Field ${String(i + 1).padStart(3, '0')}`, `Value ${i + 1}`]),
  },
  'long-text': {
    title: 'Long text diagnostic',
    fields: [
      ['Notes', 'Every sentence must stay readable and must not overlap the next field. '.repeat(12)],
      ['Following field', 'THIS VALUE MUST APPEAR BELOW ALL NOTES'],
      ['Last field', 'END OF RECORD'],
    ],
  },
  'spanning-text': {
    title: 'Page-spanning paragraph',
    fields: [['Notes', 'All sentences must remain readable across page boundaries. '.repeat(150)], ['Last field', 'END OF RECORD']],
  },
  'unbroken-text': {
    title: 'Long identifier',
    fields: [['Code', `first\r\n\r\n${'Ab09'.repeat(300)}\nlast`], ['Last field', 'END OF RECORD']],
  },
};

export const suppliedFontRecord = {
  title: 'Unicode font / Ελληνικά',
  fields: Array.from({ length: 70 }, (_, i) => [`Field ${i + 1}`, 'Καλημέρα café e\u0301 / readable text']),
};

export const canvasRecords = {
  'unicode-short': { title: '记录导出', fields: [['姓名', '李明'], ['金额', '¥1,980']] },
  'unicode-long': {
    title: '记录导出 / Export',
    fields: [
      ...Array.from({ length: 60 }, (_, i) => [`字段 ${i + 1}`, `中文内容需要完整保留，换行以后不能重叠。👩🏽‍💻 e\u0301 ${'可读文本'.repeat(10)}`]),
      ['最后字段', '全部内容结束 / END OF RECORD'],
    ],
  },
};
