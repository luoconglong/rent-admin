// src/stores/data.js
import { ref, reactive } from 'vue'
import { supabase } from '../supabase.js'

export const houses = ref([])
export const rooms = ref([])
export const tenants = ref([])
export const bills = ref([])
export const meters = ref([])
export const owners = ref([])
export const expends = ref([])
export const propertySettings = ref([])
export const memos = ref([])
export const globalRemindDays = ref(3)

export const stats = reactive({
  houseCount: 0, roomCount: 0, rentingCount: 0, ownerCount: 0,
  pendingCount: 0, urgentCount: 0, pendingRent: '0', pendingPay: '0', expiringCount: 0,
  vacantCount: 0, monthIncome: '0', todayExpire: 0
})

export const memoUnread = ref(0)
export const expiringList = ref([])
export const urgentBills = ref([])

function getUserId() {
  return localStorage.getItem('userId') || 'fm780913'
}

function safeDue(year, monthIndex, day) {
  const lastDay = new Date(year, monthIndex + 1, 0).getDate()
  const d = Math.min(Math.max(Number(day) || 1, 1), lastDay)
  return new Date(year, monthIndex, d)
}

export function calcStats() {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayTs = today.getTime()

  // 租客在租映射
  const activeTenantIds = {}
  const tenantMap = {}
  for (const t of tenants.value) {
    tenantMap[t.id] = t
    if (t.status === 'renting') activeTenantIds[t.id] = true
  }

  // 业主/物业费 set 映射
  const ownerMap = {}
  for (const ow of owners.value) ownerMap[String(ow.id)] = ow
  const psMap = {}
  for (const ps of propertySettings.value) psMap[String(ps.target_name || ps.targetName || '')] = ps

  let pendingCount = 0, pendingTotal = 0
  const nowUrgentBills = []
  let pendingPayTotal = 0

  for (const b of bills.value) {
    const unpaid = (b.total_amount || 0) - (b.paid_amount || 0)
    if (unpaid <= 0) continue
    if (b.status === 'canceled') continue

    const direction = b.direction || 'income'
    const tid = b.tenant_id || b.tenantId || ''

    // ===== 收入/待收：所有未付 income（含未来 30 天）=====
    if (direction !== 'expense') {
      // 退租租客跳过
      const ti = tenantMap[tid]
      if (ti && (ti.status === 'moved' || ti.status === 'checked_out')) continue
      // 非房租无 tenantId 跳过
      if (b.category === '房租' && (!tid || String(tid) === '0')) continue

      // 到期日
      let dueDiff = null
      if (b.due_date) {
        const dd = new Date(b.due_date); dd.setHours(0, 0, 0, 0)
        dueDiff = Math.floor((dd - today) / 86400000)
      } else if (b.bill_month) {
        const parts = b.bill_month.split('-')
        if (parts.length >= 2) {
          let dueDay = 1
          const t = tenantMap[tid]
          if (t) dueDay = Number(t.payment_day) || 1
          const dd2 = safeDue(parseInt(parts[0]), parseInt(parts[1]) - 1, dueDay)
          dd2.setHours(0, 0, 0, 0)
          dueDiff = Math.floor((dd2 - today) / 86400000)
        }
      }

      // 待收：未来 30 天及逾期都算（dueDiff === null 也计入，保守）
      if (dueDiff === null || dueDiff >= -30) {
        pendingCount++
        pendingTotal += unpaid
        if (dueDiff !== null && dueDiff <= 0) nowUrgentBills.push(b)
      }
      continue
    }

    // ===== 支出/待付：direction === 'expense' =====
    let eDiff = null
    if (b.due_date) {
      const dd = new Date(b.due_date); dd.setHours(0, 0, 0, 0)
      eDiff = Math.floor((dd - today) / 86400000)
    } else if (b.bill_month) {
      const parts = b.bill_month.split('-')
      if (parts.length >= 2) {
        let pd = Number(b.payment_day) || 0
        if (!pd && b.owner_id) {
          const ow = ownerMap[String(b.owner_id)]
          if (ow) pd = Number(ow.payment_day) || 1
        }
        if (!pd) pd = 1
        const dd2 = safeDue(parseInt(parts[0]), parseInt(parts[1]) - 1, pd)
        dd2.setHours(0, 0, 0, 0)
        eDiff = Math.floor((dd2 - today) / 86400000)
      }
    }

    // 提醒天数：物业费优先自己的 remind_days，否则 globalRemindDays
    let remind = globalRemindDays.value || 3
    if (b.category === '物业费') {
      const ps = psMap[String(b.room_no || b.roomNo || '')]
      if (ps && ps.remind_days != null) remind = Number(ps.remind_days) || 3
    }

    if (eDiff === null || eDiff <= remind) {
      pendingPayTotal += unpaid
    }
  }

  // 到期租客
  let rentingCount = 0, expiringCount = 0
  const nowExpiring = []
  for (const t of tenants.value) {
    if (t.status === 'renting') {
      rentingCount++
      if (t.end_date) {
        const ed = new Date(t.end_date); ed.setHours(0, 0, 0, 0)
        const diff = Math.ceil((ed - today) / 86400000)
        if (diff >= 0 && diff <= 30) {
          expiringCount++
          nowExpiring.push({ id: t.id, name: t.name, room: t.room_no, end_date: t.end_date })
        }
      }
    }
  }

  stats.houseCount = houses.value.length
  stats.roomCount = rooms.value.length
  stats.rentingCount = rentingCount
  stats.ownerCount = owners.value.length
  stats.pendingCount = pendingCount
  stats.urgentCount = nowUrgentBills.length
  stats.pendingRent = pendingTotal.toFixed(2)
  stats.pendingPay = pendingPayTotal.toFixed(2)
  stats.expiringCount = expiringCount
  stats.vacantCount = rooms.value.filter(r => r.status === 'vacant').length

  // 本月已收（收入）
  const cm = today.getMonth() + 1; const cy = today.getFullYear()
  let mi = 0
  for (const b of bills.value) {
    if (b.direction === 'income' && b.status === 'paid' && b.paid_time) {
      const pt = String(b.paid_time)
      const py = parseInt(pt.substring(0, 4)) || 0
      const pm = parseInt(pt.substring(5, 7)) || 0
      if (py === cy && pm === cm) mi += b.paid_amount || 0
    }
  }
  stats.monthIncome = mi.toFixed(2)

  let td = 0
  for (const t of tenants.value) {
    if (t.status === 'renting' && t.end_date) {
      const ed = new Date(t.end_date); ed.setHours(0, 0, 0, 0)
      if (ed.getTime() === today.getTime()) td++
    }
  }
  stats.todayExpire = td

  expiringList.value = nowExpiring
  urgentBills.value = nowUrgentBills
  memoUnread.value = memos.value.length
}

export async function loadAll() {
  const userId = getUserId()
  const results = await Promise.allSettled([
    supabase.from('houses').select('*').eq('user_id', userId),
    supabase.from('rooms').select('*').eq('user_id', userId),
    supabase.from('tenants').select('*').eq('user_id', userId),
    supabase.from('bills').select('*').eq('user_id', userId),
    supabase.from('meters').select('*').eq('user_id', userId),
    supabase.from('owners').select('*').eq('user_id', userId),
    supabase.from('expends').select('*').eq('user_id', userId),
    supabase.from('property_settings').select('*').eq('user_id', userId),
    supabase.from('memos').select('*').eq('user_id', userId),
  ])

  const [h, r, t, b, m, o, e, ps, memo] = results

  houses.value = h.status === 'fulfilled' ? (h.value.data || []) : []
  rooms.value = r.status === 'fulfilled' ? (r.value.data || []) : []
  tenants.value = (t.status === 'fulfilled' ? (t.value.data || []) : []).map(x => ({
    ...x,
    room_no: (r.status === 'fulfilled' ? (r.value.data || []) : []).find(rr => String(rr.id) === String(x.room_id))?.room_no || '-'
  }))
  bills.value = b.status === 'fulfilled' ? (b.value.data || []) : []
  meters.value = (m.status === 'fulfilled' ? (m.value.data || []) : []).map(x => ({
    ...x,
    room_no: (r.status === 'fulfilled' ? (r.value.data || []) : []).find(rr => String(rr.id) === String(x.room_id))?.room_no || '-'
  }))
  owners.value = o.status === 'fulfilled' ? (o.value.data || []) : []
  expends.value = e.status === 'fulfilled' ? (e.value.data || []) : []
  propertySettings.value = ps.status === 'fulfilled' ? (ps.value.data || []) : []
  memos.value = memo.status === 'fulfilled' ? (memo.value.data || []) : []

  if (b.status === 'rejected') console.error('bills 查询失败:', b.reason)
  if (e.status === 'rejected') console.error('expends 查询失败:', e.reason)

  // ★ settings 按 user_id 过滤，避免串 NULL/别的用户
  const { data: allSettings } = await supabase.from('settings').select('*').eq('user_id', userId)
  if (allSettings) {
    const apName = allSettings.find(s => s.key === 'apartmentName_' + userId || s.key === 'apartmentName')
    if (apName) localStorage.setItem('apartmentName_' + userId, apName.value)
    const payee = allSettings.find(s => s.key === 'payeeName_' + userId)
    if (payee) localStorage.setItem('payeeName_' + userId, payee.value)
    const remind = allSettings.find(s => s.key === 'globalRemindDays')
    if (remind) globalRemindDays.value = Number(remind.value) || 3
  }

  calcStats()
}