<template>
  <div>
    <div class="page-head">
      <h2>💸 收支明细</h2>
      <button class="btn primary" @click="showForm = true">+ 记一笔</button>
    </div>

    <div class="stat-grid">
      <div class="stat-card"><div class="stat-num">¥{{ totalIncome }}</div><div class="stat-label">总收入</div></div>
      <div class="stat-card"><div class="stat-num">¥{{ monthExpense }}</div><div class="stat-label">本月支出（分摊后）</div></div>
      <div class="stat-card"><div class="stat-num">¥{{ yearExpense }}</div><div class="stat-label">本年支出（分摊后）</div></div>
    </div>

    <div class="filter-bar" style="margin-bottom: 16px; display: flex; gap: 12px;">
      <button class="btn" :class="filterType === 'all' ? 'primary' : ''" @click="filterType = 'all'">全部</button>
      <button class="btn" :class="filterType === 'income' ? 'primary' : ''" @click="filterType = 'income'">只看收入</button>
      <button class="btn" :class="filterType === 'expense' ? 'primary' : ''" @click="filterType = 'expense'">只看支出</button>
    </div>

    <div v-if="!filtered.length" class="empty">暂无记录</div>
    <div v-for="e in filtered" :key="e.id" class="expend-card">
      <div class="card-top">
        <div :class="['type-tag', e.isIncome ? 'in' : 'out']">{{ e.isIncome ? '收' : '支' }}</div>
        <div class="card-info">
          <div class="card-type">{{ e.category || '-' }}</div>
          <div class="card-meta">{{ e.roomNo || '-' }} · {{ e.tenantName || '-' }}</div>
          <div class="card-note" v-if="e.note">{{ e.note }}</div>
          <div class="card-note" v-if="e.amortizeMonths > 1">📅 月分摊 ¥{{ e.amortizeMonthly }} × {{ e.amortizeMonths }}个月</div>
        </div>
        <div class="card-right">
          <div :class="['card-amount', e.isIncome ? 'green' : 'red']">{{ e.isIncome ? '+' : '-' }}¥{{ Number(e.amount).toFixed(2) }}</div>
          <div class="card-date">{{ formatDate(e.time) }}</div>
        </div>
      </div>
    </div>

    <div class="mask" v-if="showForm" @click.self="showForm = false">
      <div class="dialog">
        <h3>记一笔</h3>
        <div class="form-item"><label>类型</label><select v-model="form.direction" class="input"><option value="expense">支出</option><option value="income">收入</option></select></div>
        <div class="form-item"><label>类别</label><input v-model="form.category" class="input" placeholder="如：维修费、水费充值" /></div>
        <div class="form-item"><label>金额</label><input v-model.number="form.amount" type="number" class="input" /></div>
        <div class="form-item"><label>房间</label><input v-model="form.roomNo" class="input" placeholder="选填" /></div>
        <div class="form-item"><label>租客</label><input v-model="form.tenantName" class="input" placeholder="选填" /></div>
        <div class="form-item"><label>备注</label><input v-model="form.note" class="input" placeholder="选填" /></div>
        <div class="dialog-btns"><button class="btn" @click="showForm = false">取消</button><button class="btn primary" @click="save">保存</button></div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed } from 'vue'
import { expends, bills, owners, propertySettings, loadAll } from '../stores/data.js'
import { supabase } from '../supabase.js'

const showForm = ref(false)
const filterType = ref('all')
const form = reactive({ direction: 'expense', category: '', amount: 0, roomNo: '', tenantName: '', note: '' })

const allRecords = computed(() => {
  let list = []

  expends.value.forEach(e => {
    list.push({
      id: e.id,
      category: e.type || '其他',
      amount: e.amount || 0,
      isIncome: e.isincome || e.isIncome,
      time: e.time || e.created_at || '',
      roomNo: e.roominfo || '',
      tenantName: e.tenantname || '',
      note: '',
      amortizeMonths: Number(e.amortize_months || e.amortizeMonths) || 1,
      amortizeMonthly: Number(e.amortize_monthly || e.amortizeMonthly) || Number(e.amount) || 0,
      amortizeStart: e.amortize_start || e.amortizeStart || String(e.time || e.created_at || '').substring(0, 7)
    })
  })

  bills.value.forEach(b => {
    if (b.direction !== 'expense' || b.status !== 'paid') return
    const amt = Number(b.paid_amount || b.total_amount || 0)
    let cycle = b.rent_cycle || b.rentCycle || ''
    let monthlyRent = Number(b.monthly_rent || b.monthlyRent) || 0

    // 兜底：从 owners / propertySettings 反推周期和月租
    if (!cycle || monthlyRent <= 0) {
      if (b.category === '业主房租' && b.owner_id) {
        const ow = owners.value.find(o => String(o.id) === String(b.owner_id))
        if (ow) {
          cycle = cycle || ow.rentcycle || ow.rent_cycle || 'monthly'
          monthlyRent = monthlyRent || Number(ow.monthlyrent || ow.monthly_rent) || 0
        }
      } else if (b.category === '物业费' && (b.room_no || b.roomNo)) {
        const ps = propertySettings.value.find(p => String(p.target_name) === String(b.room_no || b.roomNo))
        if (ps) {
          cycle = cycle || ps.cycle || 'monthly'
          monthlyRent = monthlyRent || Number(ps.amount) || 0
        }
      }
    }

    const months = cycle === 'quarterly' ? 3 : (cycle === 'yearly' ? 12 : 1)
    const monthly = monthlyRent > 0 ? monthlyRent : (amt / months)
    const start = String(b.bill_month || b.billMonth || b.paid_time || b.paidTime || '').substring(0, 7)
    list.push({
      id: b.id,
      category: b.category || '其他支出',
      amount: amt,
      isIncome: false,
      time: b.paid_time || b.paidTime || b.created_at || '',
      roomNo: b.room_no || b.roomNo || '',
      tenantName: b.tenant_name || b.tenantName || '',
      note: '系统自动扣费',
      amortizeMonths: months,
      amortizeMonthly: monthly,
      amortizeStart: start
    })
  })

  return list
})

const totalIncome = computed(() => allRecords.value.filter(e => e.isIncome).reduce((s, e) => s + Number(e.amount), 0).toFixed(2))

function sumAmortized(year, month) {
  let total = 0
  for (const e of allRecords.value) {
    if (e.isIncome) continue
    const amt = Number(e.amount) || 0
    if (amt === 0) continue
    const months = Number(e.amortizeMonths) || 1
    const monthly = Number(e.amortizeMonthly) || amt
    const startYm = e.amortizeStart || String(e.time || '').substring(0, 7)
    if (months <= 1 || !startYm || startYm.length < 7) {
      const t = String(e.time || '')
      const ey = parseInt(t.substring(0, 4)) || 0
      const em = parseInt(t.substring(5, 7)) || 0
      if (ey === year && (!month || em === month)) total += amt
    } else {
      const sp = startYm.split('-')
      const sy = parseInt(sp[0]), sm = parseInt(sp[1])
      for (let k = 0; k < months; k++) {
        const d = new Date(sy, sm - 1 + k, 1)
        if (d.getFullYear() === year && (!month || d.getMonth() + 1 === month)) total += monthly
      }
    }
  }
  return total
}

const now = new Date()
const curYear = now.getFullYear()
const curMonth = now.getMonth() + 1

const monthExpense = computed(() => sumAmortized(curYear, curMonth).toFixed(2))
const yearExpense = computed(() => sumAmortized(curYear, null).toFixed(2))
const totalExpense = computed(() => sumAmortized(curYear, null).toFixed(2))
const balance = computed(() => (Number(totalIncome.value) - Number(totalExpense.value)).toFixed(2))

const filtered = computed(() => {
  let list = allRecords.value
  if (filterType.value === 'income') list = list.filter(e => e.isIncome)
  else if (filterType.value === 'expense') list = list.filter(e => !e.isIncome)
  return list.sort((a, b) => new Date(b.time) - new Date(a.time))
})

function formatDate(t) {
  if (!t) return '-'
  const d = new Date(t)
  if (isNaN(d.getTime())) return '-'
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

async function save() {
  if (!form.category || !form.amount) return alert('请填写类别和金额')
  const now = new Date().toISOString()
  await supabase.from('expends').insert({
    id: 'exp_' + Date.now(),
    type: form.category,
    amount: form.amount,
    isincome: form.direction === 'income',
    time: now,
    roominfo: form.roomNo,
    tenantname: form.tenantName
  })
  showForm.value = false
  Object.assign(form, { direction: 'expense', category: '', amount: 0, roomNo: '', tenantName: '', note: '' })
  loadAll()
}
</script>

<style scoped>
.expend-card { background: white; border-radius: 12px; padding: 14px; margin-bottom: 8px; border: 1px solid #e8ecf1; }
.card-top { display: flex; align-items: flex-start; gap: 12px; }
.type-tag { width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 600; flex-shrink: 0; }
.type-tag.in { background: #dcfce7; color: #16a34a; }
.type-tag.out { background: #fef2f2; color: #dc2626; }
.card-info { flex: 1; }
.card-type { font-size: 14px; font-weight: 500; }
.card-meta { font-size: 12px; color: #64748b; margin-top: 2px; }
.card-note { font-size: 12px; color: #94a3b8; margin-top: 2px; font-style: italic; }
.card-right { text-align: right; flex-shrink: 0; }
.card-amount { font-size: 16px; font-weight: 600; }
.card-amount.green { color: #16a34a; }
.card-amount.red { color: #dc2626; }
.card-date { font-size: 12px; color: #94a3b8; }
</style>