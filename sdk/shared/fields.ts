import type { Field, Fields } from './protocol'

function validDate(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text.startsWith('0000-')) return false
  const utc = new Date(text + 'T00:00:00Z')
  return Number.isFinite(utc.valueOf()) && utc.toISOString().slice(0, 10) === text
}

export function fieldErrors(fields: Field[], values: Fields): Fields {
  const out: Fields = Object.create(null)
  for (const field of fields) {
    const text = (values[field.id] ?? '').trim()
    if (!text) {
      if (field.required) out[field.id] = '请填写' + field.label
      continue
    }
    if (text.length > 16000) out[field.id] = '输入最多 16000 个字符'
    else if (field.kind === 'CHOICE' && !field.choices.includes(text)) out[field.id] = '请选择列表中的选项'
    else if (
      field.kind === 'INTEGER' &&
      (!/^[+-]?\d+$/.test(text) ||
        BigInt(text) < -9223372036854775808n ||
        BigInt(text) > 9223372036854775807n)
    )
      out[field.id] = '请输入 64 位范围内的整数'
    else if (field.kind === 'DECIMAL' && !/^-?\d{1,30}(?:\.\d{1,12})?$/.test(text))
      out[field.id] = '请输入有效小数，最多 30 位整数和 12 位小数'
    else if (field.kind === 'DATE' && !validDate(text)) out[field.id] = '请选择有效日期'
  }
  return out
}
