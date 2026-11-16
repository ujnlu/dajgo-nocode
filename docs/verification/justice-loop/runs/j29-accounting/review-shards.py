import json, sys
d=sys.argv[1].rstrip('/')+'/'
def upd(name, rows):
    j=json.load(open(d+name,encoding='utf-8'))
    for rec,new in zip(j['records'],rows):
        for k in new.pop('_drop',[]): rec.pop(k,None)
        rec.update(new)
    json.dump(j,open(d+name,'w',encoding='utf-8'),ensure_ascii=False,indent=1); return len(j['records'])
# 已批准分录: JE-2026-0901 (现金→收入 5000), JE-2026-0903 (管理费用→银行 1200)  → 科目累计按这两张凭证的行累加
acc=[
 dict(code='1001', name='库存现金', type='资产', debit=5000, credit=0, debitBalance=0, creditBalance=0, note='现金收款由出纳登记。'),
 dict(code='1002', name='银行存款', type='资产', debit=0, credit=1200, debitBalance=0, creditBalance=1200, note='基本户。'),
 dict(code='1122', name='应收账款', type='资产', debit=0, credit=0, debitBalance=0, creditBalance=0, note='按客户明细核算。'),
 dict(code='2202', name='应付账款', type='负债', debit=0, credit=0, debitBalance=0, creditBalance=0, note='按供应商明细核算。'),
 dict(code='6001', name='主营业务收入', type='收入', debit=0, credit=5000, debitBalance=0, creditBalance=5000, note='确认收入时贷记。'),
 dict(code='6602', name='管理费用', type='费用', debit=1200, credit=0, debitBalance=0, creditBalance=0, note='办公、差旅等费用。'),
]
# 借方余额 = max(debit-credit,0), 贷方余额 = max(credit-debit,0)
for a in acc:
    diff=a['credit']-a['debit']; a['creditBalance']=diff if diff>0 else 0; a['debitBalance']=-diff if diff<0 else 0
n1=upd('Account.json',acc)
je=[
 dict(number='JE-2026-0901', date='2026-09-01', description='收到客户现金货款', approvalStatus='Approved', approvedAt='2026-09-01T09:30:00.000Z', note='已入账。', _drop=['rejectReason']),
 dict(number='JE-2026-0902', date='2026-09-02', description='采购办公用品（待审批）', approvalStatus='Submitted', note='等待审批人批准。', _drop=['approvedAt','rejectReason']),
 dict(number='JE-2026-0903', date='2026-09-03', description='支付管理费用', approvalStatus='Approved', approvedAt='2026-09-03T14:00:00.000Z', note='银行转账支付。', _drop=['rejectReason']),
 dict(number='JE-2026-0904', date='2026-09-04', description='计提应付账款（草稿）', approvalStatus='Draft', note='尚未录入分录行。', _drop=['approvedAt','rejectReason']),
 dict(number='JE-2026-0905', date='2026-09-05', description='错误凭证（已驳回）', approvalStatus='Rejected', rejectReason='借贷不平衡，请重新填写。', note='退回会计重新编制。', _drop=['approvedAt']),
 dict(number='JE-2026-0906', date='2026-09-05', description='暂估销售收入', approvalStatus='Draft', note='月末按合同暂估。', _drop=['approvedAt','rejectReason']),
 dict(number='JE-2026-0907', date='2026-09-06', description='收回应收账款', approvalStatus='Submitted', note='客户回款已到账。', _drop=['approvedAt','rejectReason']),
 dict(number='JE-2026-0908', date='2026-09-06', description='支付供应商货款', approvalStatus='Draft', note='待补分录行。', _drop=['approvedAt','rejectReason']),
 dict(number='JE-2026-0909', date='2026-08-28', description='上月结转（已批准）', approvalStatus='Approved', approvedAt='2026-08-28T10:00:00.000Z', note='期末结转损益。', _drop=['rejectReason']),
 dict(number='JE-2026-0910', date='2026-08-29', description='报销差旅费', approvalStatus='Draft', note='附发票 3 张。', _drop=['approvedAt','rejectReason']),
 dict(number='JE-2026-0911', date='2026-08-30', description='银行手续费', approvalStatus='Submitted', note='月度账户管理费。', _drop=['approvedAt','rejectReason']),
 dict(number='JE-2026-0912', date='2026-08-31', description='退回多收货款', approvalStatus='Rejected', rejectReason='缺少原始单据。', note='补齐单据后重新提交。', _drop=['approvedAt']),
]
n2=upd('JournalEntry.json',je)
lines=[
 dict(summary='收到现金货款 借：库存现金', entry='JE-2026-0901', account='库存现金', debit=5000, credit=0),
 dict(summary='收到现金货款 贷：主营业务收入', entry='JE-2026-0901', account='主营业务收入', debit=0, credit=5000),
 dict(summary='支付管理费用 借：管理费用', entry='JE-2026-0903', account='管理费用', debit=1200, credit=0),
 dict(summary='支付管理费用 贷：银行存款', entry='JE-2026-0903', account='银行存款', debit=0, credit=1200),
 dict(summary='采购办公用品 借：管理费用', entry='JE-2026-0902', account='管理费用', debit=800, credit=0),
 dict(summary='采购办公用品 贷：应付账款', entry='JE-2026-0902', account='应付账款', debit=0, credit=800),
]
n3=upd('JournalLine.json',lines)
print('shards edited', n1,n2,n3)
