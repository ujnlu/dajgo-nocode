// PT COMEX 清关业务管理系统 —— 载荷生成器（中文界面 + 巴西葡语翻译，两套标签只写一次）
import fs from 'node:fs';
import { PT } from './pt-dictionary.mjs';

const entities = [];
const tr = { entities: {}, views: {}, navigation: {} };

function E(name, [zh, pt], requestTerm, primaryField, fields) {
  const out = { name, label: zh, requestTerm, primaryField, fields: [] };
  const t = { label: pt, fields: {} };
  for (const f of fields) {
    const [fname, [fzh, fpt], type, extra = {}] = f;
    out.fields.push({ name: fname, label: fzh, type, ...extra });
    t.fields[fname] = fpt;
  }
  entities.push(out); tr.entities[name] = t; return out;
}
const auto = (prefix, padding = 4) => ({ required: true, sourceType: 'autonumber', autonumberFormat: { prefix, padding } });
const rel = (entity, extra = {}) => ({ relationEntity: entity, ...extra });
const st = (options, transitions) => ({ options, transitions });
const o = (value, category) => ({ value, category });

E('Employee', ['员工', 'Funcionário'], '员工', 'employeeNo', [
  ['employeeNo', ['员工编号', 'Código do funcionário'], 'text', auto('EMP-', 3)],
  ['name', ['姓名', 'Nome'], 'text', { required: true,  }],
  ['role', ['系统角色', 'Papel no sistema'], 'text', { required: true, options: ['admin', 'owner', 'sales', 'service', 'product', 'quote', 'logistics', 'finance'] }],
  ['department', ['部门', 'Departamento'], 'text', { required: true }],
  ['title', ['岗位', 'Cargo'], 'text', { required: true }],
  ['active', ['在职', 'Ativo'], 'boolean', {}],
  ['joinedOn', ['入职日期', 'Data de admissão'], 'date', {}],
  ['settledRevenueTotal', ['承接结算收入合计', 'Receita fechada acumulada'], 'currency', { derived: true, rollup: {"entity":"Settlement","via":"commissionOwner","aggregate":"sum","field":"revenueTotal"} }],
]);

E('Customer', ['客户', 'Cliente'], '客户', 'customerNo', [
  ['customerNo', ['客户编号', 'Código do cliente'], 'text', auto('CUS-')],
  ['name', ['客户名称', 'Razão social'], 'text', { required: true, required: true }],
  ['taxId', ['CNPJ / CPF', 'CNPJ / CPF'], 'text', { required: true,  }],
  ['contactName', ['主要联系人', 'Contato principal'], 'text', {}],
  ['phone', ['联系电话', 'Telefone'], 'text', {}],
  ['salesOwner', ['主业务员', 'Vendedor responsável'], 'relation', rel('Employee', { required: true })],
  ['assignReason', ['分配原因', 'Motivo da atribuição'], 'text', { required: true }],
  ['region', ['所在州 / 地区', 'Estado / região'], 'text', { required: true }],
  ['createdOn', ['建档日期', 'Data de cadastro'], 'date', {}],
  ['status', ['归属状态', 'Situação de titularidade'], 'status', st(
    [o('待分配', 'pending'), o('正常', 'positive'), o('归属冲突', 'negative'), o('已停用', 'neutral')],
    [{ from: '待分配', to: '正常', label: '确认归属', allowedRoles: ['admin', 'owner'] },
     { from: '正常', to: '归属冲突', label: '标记归属冲突', allowedRoles: ['admin', 'owner', 'sales'] },
     { from: '归属冲突', to: '正常', label: '老板定案归属', allowedRoles: ['admin', 'owner'] },
     { from: '正常', to: '已停用', label: '停用客户', allowedRoles: ['admin', 'owner'] }])],
]);

E('IntakeDocument', ['收件文件', 'Documento recebido'], '文件', 'docNo', [
  ['docNo', ['文件编号', 'Código do documento'], 'text', auto('DOC-')],
  ['customer', ['客户', 'Cliente'], 'relation', rel('Customer', { required: true })],
  ['channel', ['接收渠道', 'Canal de recebimento'], 'text', { required: true, options: ['微信', 'WhatsApp', '邮件', '线下交接'] }],
  ['fileName', ['文件名', 'Nome do arquivo'], 'text', { required: true }],
  ['fileHash', ['文件指纹 (hash)', 'Hash do arquivo'], 'text', { required: true,  }],
  ['original', ['客户原件（Excel / PDF / Word / 图片）', 'Arquivo original'], 'file', { required: true }],
  ['senderName', ['客户发送人', 'Remetente do cliente'], 'text', {}],
  ['receivedAt', ['接收时间', 'Recebido em'], 'datetime', { required: true }],
  ['receivedBy', ['接收人', 'Recebido por'], 'relation', rel('Employee')],
  ['purpose', ['归属用途', 'Finalidade'], 'text', { options: ['待选择', '初始清单', '补充资料', '客户修订', '最终装箱单', '仅归档参考'] }],
  ['businessCase', ['归属业务单', 'Processo de importação'], 'relation', rel('BusinessCase')],
  ['assignReason', ['归属理由', 'Justificativa da vinculação'], 'text', { required: true }],
  ['status', ['归属状态', 'Situação da vinculação'], 'status', st(
    [o('待归属', 'pending'), o('已归属', 'positive'), o('重复疑似', 'negative'), o('归属冲突', 'negative')],
    [{ from: '待归属', to: '已归属', label: '归属到业务单', allowedRoles: ['admin', 'owner', 'sales', 'service'] },
     { from: '待归属', to: '重复疑似', label: '标记重复疑似', allowedRoles: ['admin', 'owner', 'sales', 'service'] },
     { from: '重复疑似', to: '已归属', label: '确认非重复并归属', allowedRoles: ['admin', 'owner'] },
     { from: '已归属', to: '归属冲突', label: '标记归属冲突', allowedRoles: ['admin', 'owner', 'sales'] },
     { from: '归属冲突', to: '已归属', label: '老板改归属并重建派生', allowedRoles: ['admin', 'owner'] }])],
  ['derivedListValue', ['派生清单货值', 'Valor da lista derivada'], 'currency', { derived: true, rollup: {"entity":"ListRevision","via":"sourceDocument","aggregate":"sum","field":"totalAmount"} }],
]);

E('BusinessCase', ['进口业务单', 'Processo de importação'], '业务单', 'caseNo', [
  ['caseNo', ['业务单号', 'Número do processo'], 'text', auto('BC-')],
  ['customer', ['客户', 'Cliente'], 'relation', rel('Customer', { required: true })],
  ['title', ['业务摘要', 'Resumo do negócio'], 'text', { required: true,  }],
  ['salesOwner', ['主业务员', 'Vendedor responsável'], 'relation', rel('Employee')],
  ['targetPort', ['目标进口港', 'Porto de destino'], 'text', { options: ['桑托斯港 (Santos)', '巴拉那瓜港 (Paranaguá)', '伊塔雅伊港 (Itajaí)', '纳韦甘蒂斯港 (Navegantes)', '里约热内卢港 (Rio de Janeiro)'] }],
  ['expectedCbm', ['预估体积 (CBM)', 'Volume estimado (m³)'], 'number', {}],
  ['itemCount', ['商品行数', 'Linhas de produto'], 'number', { derived: true, rollup: { entity: 'ProductItem', via: 'businessCase', aggregate: 'count' } }],
  ['createdOn', ['建单日期', 'Aberto em'], 'date', {}],
  ['status', ['业务阶段', 'Etapa do processo'], 'status', st(
    [o('草稿', 'neutral'), o('等待资料', 'pending'), o('分析中', 'pending'), o('码头评估', 'pending'), o('可报价', 'positive'), o('已关闭', 'neutral'), o('客户放弃', 'negative')],
    [{ from: '草稿', to: '等待资料', label: '发起并催收资料', allowedRoles: ['admin', 'owner', 'sales', 'service'] },
     { from: '等待资料', to: '分析中', label: '资料齐全转分析', allowedRoles: ['admin', 'owner', 'sales', 'product'] },
     { from: '分析中', to: '码头评估', label: '转码头方案评估', allowedRoles: ['admin', 'owner', 'product', 'quote'] },
     { from: '码头评估', to: '可报价', label: '开放报价', allowedRoles: ['admin', 'owner', 'quote'] },
     { from: '可报价', to: '已关闭', label: '关闭业务单', allowedRoles: ['admin', 'owner'] },
     { from: '等待资料', to: '客户放弃', label: '登记客户放弃', allowedRoles: ['admin', 'owner', 'sales'] }])],
  ['listValueTotal', ['清单货值合计', 'Valor das listas'], 'currency', { derived: true, rollup: {"entity":"ListRevision","via":"businessCase","aggregate":"sum","field":"totalAmount"} }],
  ['scenarioCostTotal', ['码头方案成本合计', 'Custo dos cenários'], 'currency', { derived: true, rollup: {"entity":"PortScenario","via":"businessCase","aggregate":"sum","field":"terminalCost"} }],
  ['quotedTotal', ['报价总额合计', 'Total cotado'], 'currency', { derived: true, rollup: {"entity":"QuoteVersion","via":"businessCase","aggregate":"sum","field":"customerTotal"} }],
]);

E('ListRevision', ['清单版本', 'Versão da lista'], '清单', 'revisionNo', [
  ['revisionNo', ['清单版本号', 'Número da versão'], 'text', auto('LR-')],
  ['businessCase', ['业务单', 'Processo'], 'relation', rel('BusinessCase', { required: true })],
  ['sourceDocument', ['来源文件', 'Documento de origem'], 'relation', rel('IntakeDocument')],
  ['kind', ['版本类型', 'Tipo de versão'], 'text', { required: true, options: ['初始清单', '客户修订', '最终装箱单'] }],
  ['lineCount', ['商品行数', 'Linhas'], 'number', {}],
  ['totalAmount', ['货值合计', 'Valor total'], 'currency', { currency: 'USD' }],
  ['receivedOn', ['版本日期', 'Data da versão'], 'date', {}],
  ['diffNote', ['与上一版差异', 'Diferenças em relação à versão anterior'], 'text', { required: true }],
  ['errorLines', ['导入错误行数', 'Linhas com erro'], 'number', {}],
  ['missingLines', ['缺失必填行数', 'Linhas com dados faltando'], 'number', {}],
  ['duplicateLines', ['重复行数', 'Linhas duplicadas'], 'number', {}],
  ['importNote', ['导入结果说明', 'Resultado da importação'], 'text', { required: true }],
  ['status', ['版本状态', 'Situação da versão'], 'status', st(
    [o('已上传', 'pending'), o('映射中', 'pending'), o('待确认', 'pending'), o('已生效', 'positive'), o('解析失败', 'negative'), o('已被新版本替代', 'neutral')],
    [{ from: '已上传', to: '映射中', label: '开始字段映射', allowedRoles: ['admin', 'owner', 'product', 'sales'] },
     { from: '映射中', to: '待确认', label: '提交行级校验', allowedRoles: ['admin', 'owner', 'product'] },
     { from: '待确认', to: '已生效', label: '采用为当前版本', allowedRoles: ['admin', 'owner', 'product', 'quote'] },
     { from: '映射中', to: '解析失败', label: '登记解析失败', allowedRoles: ['admin', 'owner', 'product'] },
     { from: '已生效', to: '已被新版本替代', label: '被新版本替代', allowedRoles: ['admin', 'owner', 'product', 'quote'] }])],
  ['itemUnitPriceTotal', ['商品单价合计', 'Soma dos preços unitários'], 'currency', { derived: true, rollup: {"entity":"ProductItem","via":"listRevision","aggregate":"sum","field":"unitPrice"} }],
  ['quotedFromRevision', ['本版本报价总额', 'Cotado nesta versão'], 'currency', { derived: true, rollup: {"entity":"QuoteVersion","via":"listRevision","aggregate":"sum","field":"customerTotal"} }],
  ['avgLineValue', ['行均货值', 'Valor médio por linha'], 'number', { derived: true, formula: "round(totalAmount / max(lineCount, 1))" }],
]);

E('ProductItem', ['预订单商品行', 'Item do pré-pedido'], '商品', 'itemNo', [
  ['itemNo', ['商品行号', 'Número da linha'], 'text', auto('PI-')],
  ['businessCase', ['业务单', 'Processo'], 'relation', rel('BusinessCase', { required: true })],
  ['listRevision', ['清单版本', 'Versão da lista'], 'relation', rel('ListRevision')],
  ['productName', ['品名', 'Descrição do produto'], 'text', { required: true,  }],
  ['model', ['型号 / 规格', 'Modelo / especificação'], 'text', {}],
  ['material', ['材质', 'Material'], 'text', { required: true }],
  ['quantity', ['数量', 'Quantidade'], 'number', {}],
  ['unitPrice', ['单价', 'Preço unitário'], 'currency', { currency: 'USD' }],
  ['ncmCode', ['NCM 编码', 'Código NCM'], 'text', {}],
  ['ncmSource', ['NCM 来源', 'Origem do NCM'], 'text', { options: ['待定', '商品库复用', 'AI 候选 + 人工确认'] }],
  ['declarationScope', ['申报范围', 'Escopo de declaração'], 'text', { required: true, options: ['待确认', '需报关申报', '不纳入申报'] }],
  ['excludeReason', ['不申报依据', 'Justificativa da exclusão'], 'text', { required: true }],
  ['certRequired', ['需要认证 / 许可', 'Exige certificação'], 'boolean', {}],
  ['ncmStatus', ['NCM 核实状态', 'Situação da verificação NCM'], 'status', st(
    [o('待补资料', 'pending'), o('待核实', 'pending'), o('核实中', 'pending'), o('官方校验', 'pending'), o('已确认', 'positive'), o('核实后仍无法确定', 'negative'), o('认证缺失阻断', 'negative')],
    [{ from: '待补资料', to: '待核实', label: '资料补齐转核实', allowedRoles: ['admin', 'owner', 'product', 'sales'] },
     { from: '待核实', to: '核实中', label: '开始核实', allowedRoles: ['admin', 'owner', 'product'] },
     { from: '核实中', to: '官方校验', label: '送官方校验', allowedRoles: ['admin', 'owner', 'product'] },
     { from: '官方校验', to: '已确认', label: '确认最终 NCM 与申报范围', allowedRoles: ['admin', 'owner', 'product'], requireFields: ['ncmCode', 'ncmSource'] },
     { from: '核实中', to: '核实后仍无法确定', label: '登记无法确定', allowedRoles: ['admin', 'owner', 'product'] },
     { from: '核实中', to: '认证缺失阻断', label: '标记认证缺失阻断', allowedRoles: ['admin', 'owner', 'product'] },
     { from: '认证缺失阻断', to: '已确认', label: '认证补齐后确认', allowedRoles: ['admin', 'owner', 'product'], requireFields: ['ncmCode', 'ncmSource'] }])],
]);

E('CertAsset', ['认证资产', 'Ativo de certificação'], '认证', 'certNo', [
  ['certNo', ['认证编号', 'Código da certificação'], 'text', auto('CERT-')],
  ['agency', ['监管机构', 'Órgão regulador'], 'text', { required: true, options: ['INMETRO', 'ANATEL', 'ANVISA', 'MAPA / Vigiagro', '其他'] }],
  ['lpcoNote', ['LPCO 与装运前准备要求', 'LPCO e preparação pré-embarque'], 'text', { required: true }],
  ['goodsKind', ['适用货物类别', 'Categoria de mercadoria'], 'text', { options: ['工业品', '电子与通信', '医疗器械与食品接触', '农业、植物、动物及食品', '其他'] }],
  ['holder', ['持证人 / 厂商', 'Detentor / fabricante'], 'text', { required: true, required: true }],
  ['scopeDesc', ['适用范围', 'Escopo de aplicação'], 'text', { required: true }],
  ['productItem', ['关联商品行', 'Item vinculado'], 'relation', rel('ProductItem')],
  ['issuedOn', ['签发日期', 'Emitido em'], 'date', {}],
  ['validUntil', ['有效期至', 'Válido até'], 'date', {}],
  ['evidenceNote', ['原件来源与存档位置', 'Origem e arquivamento do original'], 'text', { required: true }],
  ['status', ['认证状态', 'Situação da certificação'], 'status', st(
    [o('待判定', 'pending'), o('需要认证', 'pending'), o('办理中', 'pending'), o('已有效', 'positive'), o('已过期', 'negative'), o('不适用', 'neutral')],
    [{ from: '待判定', to: '需要认证', label: '判定为需要认证', allowedRoles: ['admin', 'owner', 'product'] },
     { from: '待判定', to: '不适用', label: '判定为不适用', allowedRoles: ['admin', 'owner', 'product'] },
     { from: '需要认证', to: '办理中', label: '开始办理', allowedRoles: ['admin', 'owner', 'product'] },
     { from: '办理中', to: '已有效', label: '登记第三方结果并发布', allowedRoles: ['admin', 'owner', 'product'] },
     { from: '已有效', to: '已过期', label: '标记过期', allowedRoles: ['admin', 'owner', 'product'] }])],
  ['validDays', ['有效期天数', 'Dias de validade'], 'number', { derived: true, formula: "validUntil - issuedOn" }],
]);

E('PortScenario', ['码头方案', 'Cenário portuário'], '码头', 'scenarioNo', [
  ['scenarioNo', ['方案编号', 'Código do cenário'], 'text', auto('PS-')],
  ['businessCase', ['业务单', 'Processo'], 'relation', rel('BusinessCase', { required: true })],
  ['port', ['进口港', 'Porto de importação'], 'text', { required: true, options: ['桑托斯港 (Santos)', '巴拉那瓜港 (Paranaguá)', '伊塔雅伊港 (Itajaí)', '纳韦甘蒂斯港 (Navegantes)', '里约热内卢港 (Rio de Janeiro)'] }],
  ['terminal', ['码头', 'Terminal'], 'text', { required: true }],
  ['declaredValueRef', ['申报参考值合计', 'Valor de referência declarado'], 'currency', {}],
  ['taxTotal', ['税费合计', 'Total de tributos'], 'currency', {}],
  ['terminalCost', ['码头与运营成本', 'Custos portuários e operacionais'], 'currency', {}],
  ['totalCost', ['综合成本', 'Custo total'], 'currency', { derived: true, formula: 'taxTotal + terminalCost' }],
  ['recommended', ['系统推荐方案', 'Cenário recomendado'], 'boolean', {}],
  ['chosenReason', ['选择 / 偏离理由', 'Motivo da escolha'], 'text', { required: true }],
  ['dataFetchedAt', ['基础数据获取时间', 'Dados obtidos em'], 'datetime', { required: true }],
  ['quotedOnScenario', ['本方案报价总额', 'Cotado neste cenário'], 'currency', { derived: true, rollup: {"entity":"QuoteVersion","via":"portScenario","aggregate":"sum","field":"customerTotal"} }],
]);

E('QuoteVersion', ['报价版本', 'Versão da cotação'], '报价', 'quoteNo', [
  ['quoteNo', ['报价版本号', 'Número da cotação'], 'text', auto('QT-')],
  ['businessCase', ['业务单', 'Processo'], 'relation', rel('BusinessCase', { required: true })],
  ['listRevision', ['清单版本', 'Versão da lista'], 'relation', rel('ListRevision')],
  ['portScenario', ['码头方案', 'Cenário portuário'], 'relation', rel('PortScenario')],
  ['fxRate', ['汇率 USD→BRL', 'Câmbio USD→BRL'], 'number', {}],
  ['costTotal', ['内部成本合计', 'Custo interno total'], 'currency', { required: true }],
  ['customerTotal', ['客户报价总额', 'Valor total ao cliente'], 'currency', { required: true }],
  ['grossMargin', ['毛利', 'Margem bruta'], 'currency', { derived: true, formula: 'customerTotal - costTotal' }],
  ['sourceFetchedAt', ['关键来源获取时间', 'Fontes obtidas em'], 'datetime', { required: true }],
  ['validUntil', ['报价有效期至', 'Cotação válida até'], 'date', {}],
  ['previousQuote', ['上一报价版本', 'Versão anterior'], 'relation', rel('QuoteVersion')],
  ['previousTotal', ['上一版客户报价', 'Valor da versão anterior'], 'currency', {}],
  ['totalDelta', ['较上一版差额', 'Diferença vs versão anterior'], 'currency', { derived: true, formula: 'customerTotal - previousTotal' }],
  ['changeReason', ['本版变更原因', 'Motivo desta versão'], 'text', { required: true }],
  ['reviewNote', ['复核 / 审批意见', 'Parecer da revisão'], 'text', { required: true }],
  ['customerConfirmChannel', ['客户确认渠道与证据', 'Canal e evidência da confirmação'], 'text', { required: true }],
  ['status', ['报价状态', 'Situação da cotação'], 'status', st(
    [o('草稿', 'neutral'), o('待老板资料复核', 'pending'), o('待老板正式审批', 'pending'), o('已批准', 'positive'), o('已发送客户', 'pending'), o('已被客户接受', 'positive'), o('已退回', 'negative'), o('已过期', 'negative'), o('已被新版本替代', 'neutral')],
    [{ from: '草稿', to: '待老板资料复核', label: '提交资料复核', allowedRoles: ['admin', 'quote', 'sales'] },
     { from: '待老板资料复核', to: '待老板正式审批', label: '老板资料复核通过', allowedRoles: ['admin', 'owner'] },
     { from: '待老板资料复核', to: '已退回', label: '资料复核退回', allowedRoles: ['admin', 'owner'] },
     { from: '待老板正式审批', to: '已批准', label: '老板正式报价审批通过', allowedRoles: ['admin', 'owner'] },
     { from: '待老板正式审批', to: '已退回', label: '正式审批退回', allowedRoles: ['admin', 'owner'] },
     { from: '已批准', to: '已发送客户', label: '记录外发客户', allowedRoles: ['admin', 'owner', 'sales', 'service'] },
     { from: '已发送客户', to: '已被客户接受', label: '记录客户确认', allowedRoles: ['admin', 'owner', 'sales', 'service'] },
     { from: '已发送客户', to: '已过期', label: '标记报价过期', allowedRoles: ['admin', 'owner', 'quote'] },
     { from: '已退回', to: '草稿', label: '修订后重提', allowedRoles: ['admin', 'quote', 'sales'] },
     { from: '已批准', to: '已被新版本替代', label: '关键字段变化，转新版本', allowedRoles: ['admin', 'owner', 'quote'] },
     { from: '已发送客户', to: '已被新版本替代', label: '关键字段变化，转新版本', allowedRoles: ['admin', 'owner', 'quote'] }])],
]);

E('ImportOrder', ['正式订单', 'Pedido formal'], '订单', 'orderNo', [
  ['orderNo', ['订单号', 'Número do pedido'], 'text', auto('ORD-')],
  ['customer', ['客户', 'Cliente'], 'relation', rel('Customer', { required: true })],
  ['businessCase', ['来源业务单', 'Processo de origem'], 'relation', rel('BusinessCase')],
  ['quoteVersion', ['采用报价版本', 'Cotação adotada'], 'relation', rel('QuoteVersion', { required: true })],
  ['port', ['目的港', 'Porto de destino'], 'text', { options: ['桑托斯港 (Santos)', '巴拉那瓜港 (Paranaguá)', '伊塔雅伊港 (Itajaí)', '纳韦甘蒂斯港 (Navegantes)', '里约热内卢港 (Rio de Janeiro)'] }],
  ['etd', ['预计开船 ETD', 'ETD previsto'], 'date', {}],
  ['eta', ['预计到港 ETA', 'ETA previsto'], 'date', {}],
  ['finalPackingAdopted', ['已采用最终装箱单', 'Packing list final adotado'], 'boolean', {}],
  ['shipmentLocked', ['发货锁定', 'Embarque travado'], 'boolean', {}],
  ['blockNote', ['当前阻断说明', 'Bloqueios atuais'], 'text', { required: true }],
  ['status', ['订单阶段', 'Etapa do pedido'], 'status', st(
    [o('已确认', 'pending'), o('执行中', 'pending'), o('待结算', 'pending'), o('已归档', 'positive'), o('暂停', 'negative'), o('已取消', 'negative'), o('结算阻断', 'negative')],
    [{ from: '已确认', to: '执行中', label: '进入执行', allowedRoles: ['admin', 'owner', 'sales', 'logistics'] },
     { from: '执行中', to: '待结算', label: '配送完成转结算', allowedRoles: ['admin', 'owner', 'logistics', 'finance'] },
     { from: '待结算', to: '已归档', label: '结算确认并归档', allowedRoles: ['admin', 'owner', 'finance'] },
     { from: '待结算', to: '结算阻断', label: '登记结算阻断', allowedRoles: ['admin', 'owner', 'finance'] },
     { from: '结算阻断', to: '待结算', label: '阻断解除', allowedRoles: ['admin', 'owner', 'finance'] },
     { from: '执行中', to: '暂停', label: '暂停订单', allowedRoles: ['admin', 'owner'] },
     { from: '已确认', to: '已取消', label: '取消订单', allowedRoles: ['admin', 'owner'] }])],
  ['freightTotal', ['采用运费合计', 'Frete total'], 'currency', { derived: true, rollup: {"entity":"Shipment","via":"order","aggregate":"sum","field":"rateAmount"} }],
  ['chargeTotal', ['费用合计', 'Total de lançamentos'], 'currency', { derived: true, rollup: {"entity":"Charge","via":"order","aggregate":"sum","field":"amount"} }],
  ['paymentTotal', ['收付款合计', 'Total pago/recebido'], 'currency', { derived: true, rollup: {"entity":"Payment","via":"order","aggregate":"sum","field":"amount"} }],
  ['settledRevenue', ['结算收入', 'Receita fechada'], 'currency', { derived: true, rollup: {"entity":"Settlement","via":"order","aggregate":"sum","field":"revenueTotal"} }],
  ['plannedTransitDays', ['计划在途天数', 'Trânsito planejado (dias)'], 'number', { derived: true, formula: "eta - etd" }],
]);

E('Shipment', ['运输批次与货柜', 'Embarque e contêiner'], '货柜', 'shipmentNo', [
  ['shipmentNo', ['运输批次号', 'Número do embarque'], 'text', auto('SHP-')],
  ['order', ['正式订单', 'Pedido'], 'relation', rel('ImportOrder', { required: true })],
  ['carrier', ['船公司', 'Armador'], 'text', {}],
  ['bookingNo', ['订舱号 / SO', 'Booking / SO'], 'text', { required: true }],
  ['rateAmount', ['采用运价', 'Frete adotado'], 'currency', { currency: 'USD' }],
  ['rateValidUntil', ['运价有效期至', 'Frete válido até'], 'date', {}],
  ['rateFrozenAt', ['运价快照冻结时间', 'Frete congelado em'], 'datetime', {}],
  ['fxAtBooking', ['订舱时汇率', 'Câmbio na reserva'], 'number', {}],
  ['blNumber', ['提单号 MBL/HBL', 'BL (MBL/HBL)'], 'text', { required: true }],
  ['containerNo', ['柜号', 'Número do contêiner'], 'text', {}],
  ['containerType', ['柜型', 'Tipo de contêiner'], 'text', { options: ['20GP', '40GP', '40HQ'] }],
  ['sealNo', ['封号', 'Lacre'], 'text', {}],
  ['externalAlias', ['合作方别名编号', 'Código externo (alias)'], 'text', {}],
  ['etd', ['开船 ETD', 'ETD'], 'date', {}],
  ['eta', ['到港 ETA', 'ETA'], 'date', {}],
  ['status', ['物流状态', 'Situação logística'], 'status', st(
    [o('待订舱', 'pending'), o('已订舱', 'pending'), o('待装柜', 'pending'), o('已装柜', 'pending'), o('在途', 'pending'), o('已到港', 'positive'), o('甩柜', 'negative'), o('延误', 'negative')],
    [{ from: '待订舱', to: '已订舱', label: '确认订舱并冻结运价快照', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '已订舱', to: '待装柜', label: '进入待装柜', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '待装柜', to: '已装柜', label: '登记装柜与封号', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '已装柜', to: '在途', label: '开船在途', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '在途', to: '已到港', label: '登记到港', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '在途', to: '延误', label: '登记延误', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '已订舱', to: '甩柜', label: '登记甩柜', allowedRoles: ['admin', 'owner', 'logistics'] }])],
  ['transitDays', ['在途天数', 'Dias em trânsito'], 'number', { derived: true, formula: "eta - etd" }],
]);

E('DeclarationList', ['需申报清单版本', 'Lista para declaração'], '申报', 'declNo', [
  ['declNo', ['清单编号', 'Código da lista'], 'text', auto('DL-')],
  ['order', ['正式订单', 'Pedido'], 'relation', rel('ImportOrder', { required: true })],
  ['listRevision', ['绑定最终装箱单', 'Packing list final vinculado'], 'relation', rel('ListRevision', { required: true })],
  ['itemCount', ['申报商品行数', 'Linhas declaradas'], 'number', {}],
  ['generatedOn', ['生成日期', 'Gerada em'], 'date', {}],
  ['exportFormat', ['支持的导出格式（PDF / Excel）', 'Formato de exportação (PDF / Excel)'], 'text', { options: ['PDF', 'Excel', 'PDF + Excel'] }],
  ['handoverTo', ['交接报关行', 'Despachante'], 'text', { required: true }],
  ['exportedAt', ['线下交接时间', 'Entregue em'], 'datetime', {}],
  ['followUpNote', ['线下报关跟进摘要', 'Acompanhamento do despacho'], 'text', { required: true }],
  ['status', ['清单状态', 'Situação da lista'], 'status', st(
    [o('待准备', 'pending'), o('已生成清单', 'pending'), o('已导出线下交接', 'positive'), o('清单失效待重生', 'negative')],
    [{ from: '待准备', to: '已生成清单', label: '生成需申报清单', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '已生成清单', to: '已导出线下交接', label: '导出并登记线下交接', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '已生成清单', to: '清单失效待重生', label: '标记失效待重生', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '清单失效待重生', to: '已生成清单', label: '按新版本重生成', allowedRoles: ['admin', 'owner', 'logistics'] }])],
]);

E('DeliveryResult', ['提柜与配送结果', 'Retirada e entrega'], '配送', 'resultNo', [
  ['resultNo', ['结果记录编号', 'Código do registro'], 'text', auto('DR-')],
  ['order', ['正式订单', 'Pedido'], 'relation', rel('ImportOrder', { required: true })],
  ['containerNo', ['柜号', 'Contêiner'], 'text', {}],
  ['pickupAt', ['提柜时间', 'Retirado em'], 'datetime', {}],
  ['warehouse', ['目的仓库 / 收货地', 'Armazém de destino'], 'text', { required: true }],
  ['receivedBy', ['签收人', 'Recebido por'], 'text', { required: true }],
  ['damageNote', ['破损 / 短少说明', 'Avaria ou falta'], 'text', { required: true }],
  ['sourceEvidence', ['结果来源与证据', 'Origem e evidência'], 'text', { required: true,  }],
  ['status', ['配送结果状态', 'Situação da entrega'], 'status', st(
    [o('待回录提柜', 'pending'), o('已回录提柜', 'pending'), o('配送中', 'pending'), o('已签收', 'positive'), o('破损', 'negative'), o('短少', 'negative'), o('配送失败', 'negative')],
    [{ from: '待回录提柜', to: '已回录提柜', label: '记录第三方提柜结果', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '已回录提柜', to: '配送中', label: '记录发运配送', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '配送中', to: '已签收', label: '记录签收结果', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '配送中', to: '破损', label: '记录破损', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '配送中', to: '短少', label: '记录短少', allowedRoles: ['admin', 'owner', 'logistics'] },
     { from: '配送中', to: '配送失败', label: '记录配送失败', allowedRoles: ['admin', 'owner', 'logistics'] }])],
]);

E('Charge', ['费用与调整项', 'Custo e ajuste'], '费用', 'chargeNo', [
  ['chargeNo', ['费用编号', 'Código do lançamento'], 'text', auto('CHG-')],
  ['order', ['正式订单', 'Pedido'], 'relation', rel('ImportOrder', { required: true })],
  ['name', ['费用名称', 'Nome do lançamento'], 'text', { required: true, required: true }],
  ['category', ['费用大类', 'Categoria'], 'text', { required: true, options: ['海运费', '码头与港杂', '税费', '清关服务费', '国内配送', '自定义附加费'] }],
  ['direction', ['收入 / 成本', 'Receita / custo'], 'text', { required: true, options: ['收入', '成本'] }],
  ['party', ['应收 / 应付', 'A receber / a pagar'], 'text', { required: true, options: ['应收客户', '应付供应商'] }],
  ['bearer', ['承担方', 'Responsável pelo custo'], 'text', { required: true, options: ['客户承担', '内部承担'] }],
  ['amount', ['金额', 'Valor'], 'currency', { required: true }],
  ['purposeNote', ['用途与收付款方', 'Finalidade e contraparte'], 'text', { required: true,  }],
  ['quoteLineRef', ['回链报价项编码', 'Item da cotação vinculado'], 'text', {}],
  ['occurredAt', ['发生时间', 'Ocorrido em'], 'datetime', {}],
  ['status', ['审批状态', 'Situação da aprovação'], 'status', st(
    [o('待老板审批', 'pending'), o('已批准', 'positive'), o('已拒绝', 'negative')],
    [{ from: '待老板审批', to: '已批准', label: '老板批准调整项', allowedRoles: ['admin', 'owner'] },
     { from: '待老板审批', to: '已拒绝', label: '老板拒绝调整项', allowedRoles: ['admin', 'owner'] }])],
]);

E('Payment', ['收付款', 'Pagamento'], '付款', 'paymentNo', [
  ['paymentNo', ['款项编号', 'Código do pagamento'], 'text', auto('PAY-')],
  ['order', ['正式订单', 'Pedido'], 'relation', rel('ImportOrder', { required: true })],
  ['kind', ['款项类型', 'Tipo'], 'text', { required: true, options: ['客户预付款', '客户补款', '客户退款', '供应商付款'] }],
  ['amount', ['金额', 'Valor'], 'currency', { required: true }],
  ['method', ['支付方式', 'Forma de pagamento'], 'text', { options: ['电汇 TT', 'PIX', 'Boleto', '其他'] }],
  ['dueOn', ['到期日', 'Vencimento'], 'date', {}],
  ['paidOn', ['实收 / 实付日期', 'Liquidado em'], 'date', {}],
  ['evidenceNote', ['凭证与账户备注', 'Comprovante e conta'], 'text', { required: true }],
  ['status', ['收付状态', 'Situação'], 'status', st(
    [o('待收款', 'pending'), o('部分收款', 'pending'), o('已收款', 'positive'), o('逾期', 'negative'), o('待退款', 'negative')],
    [{ from: '待收款', to: '部分收款', label: '登记部分到账', allowedRoles: ['admin', 'owner', 'finance'] },
     { from: '部分收款', to: '已收款', label: '登记全额到账', allowedRoles: ['admin', 'owner', 'finance'] },
     { from: '待收款', to: '已收款', label: '登记全额到账', allowedRoles: ['admin', 'owner', 'finance'] },
     { from: '待收款', to: '逾期', label: '标记逾期', allowedRoles: ['admin', 'owner', 'finance'] },
     { from: '已收款', to: '待退款', label: '登记待退款', allowedRoles: ['admin', 'owner', 'finance'] }])],
  ['overdueDays', ['逾期天数', 'Dias de atraso'], 'number', { derived: true, formula: "paidOn - dueOn" }],
]);

E('Settlement', ['结算单', 'Fechamento'], '结算', 'settlementNo', [
  ['settlementNo', ['结算单号', 'Número do fechamento'], 'text', auto('STL-')],
  ['order', ['正式订单', 'Pedido'], 'relation', rel('ImportOrder', { required: true })],
  ['revenueTotal', ['收入合计', 'Receita total'], 'currency', { required: true }],
  ['costTotal', ['成本合计', 'Custo total'], 'currency', { required: true }],
  ['grossProfit', ['最终毛利', 'Margem bruta final'], 'currency', { derived: true, formula: 'revenueTotal - costTotal' }],
  ['quotedTotal', ['原报价金额', 'Valor cotado'], 'currency', {}],
  ['revenueDelta', ['实际与报价差异', 'Diferença vs cotação'], 'currency', { derived: true, formula: 'revenueTotal - quotedTotal' }],
  ['receivedTotal', ['已收款合计', 'Total recebido'], 'currency', {}],
  ['balanceDue', ['应补 / 应退', 'A complementar / a devolver'], 'currency', { derived: true, formula: 'revenueTotal - receivedTotal' }],
  ['commissionRate', ['佣金比例 (%)', 'Percentual de comissão'], 'number', {}],
  ['commissionAmount', ['佣金金额', 'Valor da comissão'], 'currency', { derived: true, formula: 'round((revenueTotal - costTotal) * commissionRate / 100)' }],
  ['commissionOwner', ['佣金归属业务员', 'Vendedor comissionado'], 'relation', rel('Employee')],
  ['customsActualPrice', ['结算日海关实际价格', 'Preço aduaneiro na data'], 'currency', {}],
  ['priceSource', ['价格来源与获取时间', 'Fonte e data do preço'], 'text', { required: true, required: true }],
  ['settledOn', ['结算日期', 'Fechado em'], 'date', {}],
  ['status', ['结算状态', 'Situação do fechamento'], 'status', st(
    [o('待结算', 'pending'), o('已结算', 'positive'), o('已归档', 'neutral'), o('结算阻断', 'negative')],
    [{ from: '待结算', to: '已结算', label: '生成结算版本与 PDF', allowedRoles: ['admin', 'owner', 'finance'] },
     { from: '已结算', to: '已归档', label: '老板确认佣金快照并归档', allowedRoles: ['admin', 'owner'] },
     { from: '待结算', to: '结算阻断', label: '登记结算阻断', allowedRoles: ['admin', 'owner', 'finance'] }])],
]);

E('CommunicationLog', ['客户沟通记录', 'Registro de comunicação'], '沟通', 'logNo', [
  ['logNo', ['沟通记录编号', 'Código do registro'], 'text', auto('COM-')],
  ['customer', ['客户', 'Cliente'], 'relation', rel('Customer', { required: true })],
  ['businessCase', ['业务单', 'Processo'], 'relation', rel('BusinessCase')],
  ['quoteVersion', ['关联报价版本', 'Cotação relacionada'], 'relation', rel('QuoteVersion')],
  ['channel', ['沟通渠道', 'Canal'], 'text', { required: true, options: ['微信', 'WhatsApp', '电话', '邮件', '面谈'] }],
  ['spokenBy', ['实际沟通人', 'Interlocutor interno'], 'relation', rel('Employee')],
  ['summary', ['关键摘要', 'Resumo'], 'text', { required: true,  }],
  ['customerAsk', ['客户要求', 'Solicitação do cliente'], 'text', { required: true }],
  ['commitment', ['公司承诺', 'Compromisso assumido'], 'text', {}],
  ['nextStep', ['下一步', 'Próximo passo'], 'text', {}],
  ['occurredAt', ['沟通时间', 'Ocorrido em'], 'datetime', { required: true }],
  ['status', ['口径状态', 'Situação do alinhamento'], 'status', st(
    [o('待内部确认', 'pending'), o('已确认对客口径', 'positive'), o('口径冲突待老板定案', 'negative')],
    [{ from: '待内部确认', to: '已确认对客口径', label: '确认对客口径', allowedRoles: ['admin', 'owner'], requireFields: ['commitment'] },
     { from: '待内部确认', to: '口径冲突待老板定案', label: '标记口径冲突', allowedRoles: ['admin', 'owner', 'sales', 'service'] },
     { from: '口径冲突待老板定案', to: '已确认对客口径', label: '老板定案', allowedRoles: ['admin', 'owner'], requireFields: ['commitment'] }])],
]);

E('Task', ['任务与提醒', 'Tarefa'], '任务', 'taskNo', [
  ['taskNo', ['任务编号', 'Código da tarefa'], 'text', auto('TSK-')],
  ['title', ['任务标题', 'Título'], 'text', { required: true }],
  ['kind', ['任务类型', 'Tipo'], 'text', { required: true, options: ['资料催收', '口径冲突处理', '装箱差异重审', '付款跟进', '认证跟进', '到港与提柜', '结算阻断处理'] }],
  ['owner', ['负责人', 'Responsável'], 'relation', rel('Employee', { required: true })],
  ['customer', ['客户', 'Cliente'], 'relation', rel('Customer')],
  ['businessCase', ['业务单', 'Processo'], 'relation', rel('BusinessCase')],
  ['sourceRef', ['来源对象', 'Origem'], 'text', { required: true }],
  ['dueOn', ['到期日', 'Vencimento'], 'date', { required: true }],
  ['resolution', ['处理结论', 'Desfecho'], 'text', { required: true }],
  ['status', ['任务状态', 'Situação'], 'status', st(
    [o('待办', 'pending'), o('处理中', 'pending'), o('已完成', 'positive'), o('已取消', 'neutral'), o('已升级', 'negative')],
    [{ from: '待办', to: '处理中', label: '接手任务', allowedRoles: ['admin', 'owner', 'sales', 'service', 'product', 'quote', 'logistics', 'finance'] },
     { from: '处理中', to: '已完成', label: '完成并记录结论', allowedRoles: ['admin', 'owner', 'sales', 'service', 'product', 'quote', 'logistics', 'finance'], requireFields: ['resolution'] },
     { from: '待办', to: '已升级', label: '升级给老板', allowedRoles: ['admin', 'owner', 'sales', 'service', 'logistics', 'finance'] },
     { from: '已升级', to: '处理中', label: '老板指派并接手', allowedRoles: ['admin', 'owner'] },
     { from: '待办', to: '已取消', label: '取消任务', allowedRoles: ['admin', 'owner'] }])],
]);

E('GlossaryTerm', ['业务术语', 'Termo de negócio'], '术语', 'termNo', [
  ['termNo', ['术语编号', 'Código do termo'], 'text', auto('TRM-', 3)],
  ['term', ['术语', 'Termo'], 'text', { required: true }],
  ['definition', ['定义', 'Definição'], 'text', { required: true }],
  ['domainArea', ['所属领域', 'Área'], 'text', { options: ['客户与文件', '商品与合规', '报价与审批', '订单与物流', '清关与配送', '财务与结算'] }],
  ['updatedOn', ['更新日期', 'Atualizado em'], 'date', {}],
]);

E('PermissionEntry', ['功能权限项', 'Item de permissão'], '权限', 'entryNo', [
  ['entryNo', ['权限项编号', 'Código do item'], 'text', auto('PRM-', 3)],
  ['navDomain', ['导航域', 'Domínio de navegação'], 'text', { options: ['工作台', '客户与业务', '商品与合规', '报价与审批', '订单与物流', '财务与结算', '系统与配置'] }],
  ['pages', ['核心页面', 'Páginas principais'], 'text', { required: true }],
  ['allowedRoles', ['可访问角色', 'Papéis autorizados'], 'text', { required: true }],
  ['dataScope', ['数据范围', 'Escopo de dados'], 'text', { options: ['全部', '部门', '本人负责', '协作业务'] }],
  ['sensitiveFields', ['敏感字段', 'Campos sensíveis'], 'text', { required: true }],
  ['keyActions', ['关键动作', 'Ações críticas'], 'text', { required: true }],
  ['updatedOn', ['配置更新日期', 'Atualizado em'], 'date', {}],
]);

// ---------- 视图 ----------
const views = []; const nav = [];
function V(id, [zh, pt], type, entity, route, extra = {}) {
  views.push({ id, title: zh, type, ...(entity ? { entity } : {}), ...(route ? { route } : {}), ...extra });
  tr.views[id] = pt; return id;
}
function N(group, [gzh, gpt], items) {
  for (const [viewId, [zh, pt]] of items) { tr.navigation[viewId] = pt; nav.push({ label: zh, view: viewId, group: gzh }); }
  return gzh;
}

V('dashboard', ['管理看板', 'Painel de gestão'], 'Dashboard', null, '/dashboard', { metrics: [
  { id: 'open-cases', label: '在办业务单', entity: 'BusinessCase', aggregate: 'count' },
  { id: 'pending-approvals', label: '待老板审批的报价', entity: 'QuoteVersion', aggregate: 'count', query: 'pending-approvals' },
  { id: 'blocked-items', label: 'NCM 阻断商品行', entity: 'ProductItem', aggregate: 'count', query: 'blocked-items' },
  { id: 'orders-running', label: '执行中订单', entity: 'ImportOrder', aggregate: 'count', query: 'running-orders' },
  { id: 'receivable', label: '待收款金额', entity: 'Payment', field: 'amount', aggregate: 'sum', query: 'open-receivables' },
  { id: 'settled-profit', label: '已结算毛利', entity: 'Settlement', field: 'revenueTotal', aggregate: 'sum', query: 'settled' },
  { id: 'open-tasks', label: '待办任务', entity: 'Task', aggregate: 'count', query: 'open-tasks' },
  { id: 'overdue-payments', label: '逾期款项', entity: 'Payment', aggregate: 'count', query: 'overdue-payments' },
  { id: 'containers-afloat', label: '在途货柜', entity: 'Shipment', aggregate: 'count', query: 'afloat' },
  { id: 'cert-blocked', label: '认证阻断商品行', entity: 'ProductItem', aggregate: 'count', query: 'cert-blocked' },
] });
V('workbench-approvals', ['审批工作台', 'Central de aprovações'], 'EntityList', 'QuoteVersion', '/workbench/approvals', { columns: ['quoteNo', 'businessCase', 'customerTotal', 'costTotal', 'grossMargin', 'validUntil', 'status'], filterFields: ['status'], colorField: 'status', query: 'pending-approvals' });
V('business', ['业务单', 'Processos de importação'], 'EntityList', 'BusinessCase', '/business', { columns: ['caseNo', 'customer', 'title', 'salesOwner', 'targetPort', 'itemCount', 'createdOn', 'status'], filterFields: ['status', 'targetPort'], colorField: 'status' });
V('communications', ['客户沟通时间线', 'Linha do tempo de comunicação'], 'EntityList', 'CommunicationLog', '/communications', { columns: ['logNo', 'customer', 'businessCase', 'channel', 'spokenBy', 'summary', 'commitment', 'occurredAt', 'status'], filterFields: ['status', 'channel'], colorField: 'status' });
V('products', ['预订单商品核实', 'Verificação de itens'], 'EntityList', 'ProductItem', '/products', { columns: ['itemNo', 'businessCase', 'productName', 'model', 'quantity', 'ncmCode', 'ncmSource', 'declarationScope', 'certRequired', 'ncmStatus'], filterFields: ['ncmStatus', 'declarationScope'], colorField: 'ncmStatus' });
V('quotes', ['报价版本', 'Versões de cotação'], 'EntityList', 'QuoteVersion', '/quotes', { columns: ['quoteNo', 'businessCase', 'listRevision', 'portScenario', 'costTotal', 'customerTotal', 'grossMargin', 'validUntil', 'status'], filterFields: ['status'], colorField: 'status' });
V('logistics', ['运输批次与货柜', 'Embarques e contêineres'], 'EntityList', 'Shipment', '/logistics', { columns: ['shipmentNo', 'order', 'carrier', 'bookingNo', 'containerNo', 'containerType', 'blNumber', 'externalAlias', 'rateFrozenAt', 'etd', 'eta', 'status'], filterFields: ['status', 'containerType', 'carrier'], colorField: 'status' });
V('finance', ['费用与调整项', 'Custos e ajustes'], 'EntityList', 'Charge', '/finance', { columns: ['chargeNo', 'order', 'name', 'category', 'direction', 'party', 'bearer', 'amount', 'status'], filterFields: ['status', 'category', 'direction'], colorField: 'status' });
V('tasks', ['任务与提醒', 'Tarefas e lembretes'], 'EntityList', 'Task', '/tasks', { columns: ['taskNo', 'title', 'kind', 'owner', 'customer', 'businessCase', 'sourceRef', 'dueOn', 'status'], filterFields: ['status', 'kind'], colorField: 'status' });
V('permissions', ['功能权限与数据范围', 'Permissões e escopos'], 'EntityList', 'PermissionEntry', '/permissions', { columns: ['entryNo', 'navDomain', 'pages', 'allowedRoles', 'dataScope', 'sensitiveFields', 'keyActions', 'updatedOn'], filterFields: ['navDomain', 'dataScope'] });
V('glossary', ['业务术语表', 'Glossário'], 'EntityList', 'GlossaryTerm', '/glossary', { columns: ['termNo', 'term', 'definition', 'domainArea', 'updatedOn'], filterFields: ['domainArea'] });
V('admin', ['员工与角色', 'Funcionários e papéis'], 'EntityList', 'Employee', '/admin', { columns: ['employeeNo', 'name', 'role', 'department', 'title', 'active', 'joinedOn'], filterFields: ['role', 'active'] });
V('customers', ['客户档案', 'Clientes'], 'EntityList', 'Customer', '/customers', { columns: ['customerNo', 'name', 'taxId', 'contactName', 'phone', 'salesOwner', 'region', 'status'], filterFields: ['status'], colorField: 'status' });
V('intake', ['收件箱与文件归属', 'Caixa de entrada e vinculação'], 'EntityList', 'IntakeDocument', '/intake', { columns: ['docNo', 'customer', 'channel', 'fileName', 'original', 'purpose', 'businessCase', 'receivedAt', 'status'], filterFields: ['status', 'channel'], colorField: 'status' });
V('lists', ['清单版本', 'Versões de lista'], 'EntityList', 'ListRevision', '/lists', { columns: ['revisionNo', 'businessCase', 'kind', 'lineCount', 'errorLines', 'missingLines', 'duplicateLines', 'totalAmount', 'receivedOn', 'status'], filterFields: ['status', 'kind'], colorField: 'status' });
V('certs', ['认证与监管资产', 'Certificações'], 'EntityList', 'CertAsset', '/certs', { columns: ['certNo', 'agency', 'goodsKind', 'holder', 'scopeDesc', 'lpcoNote', 'productItem', 'validUntil', 'status'], filterFields: ['status', 'agency'], colorField: 'status' });
V('scenarios', ['码头方案', 'Cenários portuários'], 'EntityList', 'PortScenario', '/scenarios', { columns: ['scenarioNo', 'businessCase', 'port', 'terminal', 'declaredValueRef', 'taxTotal', 'terminalCost', 'totalCost', 'recommended', 'dataFetchedAt'], filterFields: ['port', 'recommended'] });
V('orders', ['正式订单', 'Pedidos formais'], 'EntityList', 'ImportOrder', '/orders', { columns: ['orderNo', 'customer', 'quoteVersion', 'port', 'etd', 'eta', 'finalPackingAdopted', 'shipmentLocked', 'blockNote', 'status'], filterFields: ['status', 'port', 'finalPackingAdopted'], colorField: 'status' });
V('order-board', ['订单阶段看板', 'Quadro de pedidos'], 'KanbanBoard', 'ImportOrder', '/order-board', { stateField: 'status', cardFields: ['orderNo', 'customer', 'port', 'etd', 'eta'] });
V('declarations', ['需申报清单', 'Listas para declaração'], 'EntityList', 'DeclarationList', '/declarations', { columns: ['declNo', 'order', 'listRevision', 'itemCount', 'generatedOn', 'exportFormat', 'handoverTo', 'exportedAt', 'status'], filterFields: ['status'], colorField: 'status' });
V('deliveries', ['提柜与配送结果', 'Retiradas e entregas'], 'EntityList', 'DeliveryResult', '/deliveries', { columns: ['resultNo', 'order', 'containerNo', 'pickupAt', 'warehouse', 'receivedBy', 'damageNote', 'sourceEvidence', 'status'], filterFields: ['status'], colorField: 'status' });
V('payments', ['收付款', 'Pagamentos'], 'EntityList', 'Payment', '/payments', { columns: ['paymentNo', 'order', 'kind', 'amount', 'method', 'dueOn', 'paidOn', 'status'], filterFields: ['status', 'kind'], colorField: 'status' });
V('settlements', ['结算与归档', 'Fechamentos'], 'EntityList', 'Settlement', '/settlements', { columns: ['settlementNo', 'order', 'quotedTotal', 'revenueTotal', 'revenueDelta', 'receivedTotal', 'balanceDue', 'grossProfit', 'commissionAmount', 'settledOn', 'status'], filterFields: ['status'], colorField: 'status' });
V('log-communication', ['记录客户沟通与承诺', 'Registrar comunicação'], 'EntityForm', 'CommunicationLog', '/log-communication', { fields: ['customer', 'businessCase', 'quoteVersion', 'channel', 'spokenBy', 'summary', 'customerAsk', 'commitment', 'nextStep', 'occurredAt'] });
V('schedule', ['船期与到港日历', 'Calendário de embarques'], 'CalendarView', 'Shipment', '/schedule', { schedule: { dateField: 'eta' } });

N('workbench', ['工作台', 'Central de trabalho'], [['dashboard', ['管理看板', 'Painel de gestão']], ['workbench-approvals', ['审批工作台', 'Central de aprovações']], ['order-board', ['订单阶段看板', 'Quadro de pedidos']], ['tasks', ['任务与提醒', 'Tarefas e lembretes']]]);
N('customer', ['客户与业务', 'Clientes e processos'], [['customers', ['客户档案', 'Clientes']], ['intake', ['收件箱与归属', 'Caixa de entrada']], ['business', ['业务单', 'Processos']], ['lists', ['清单版本', 'Versões de lista']], ['communications', ['沟通时间线', 'Comunicação']], ['log-communication', ['记录沟通与承诺', 'Registrar comunicação']]]);
N('compliance', ['商品与合规', 'Produtos e conformidade'], [['products', ['预订单商品核实', 'Itens do pré-pedido']], ['certs', ['认证与监管', 'Certificações']], ['scenarios', ['码头方案', 'Cenários portuários']]]);
N('quoting', ['报价与订单', 'Cotação e pedidos'], [['quotes', ['报价版本', 'Cotações']], ['orders', ['正式订单', 'Pedidos']]]);
N('logisticsNav', ['物流与清关', 'Logística e despacho'], [['logistics', ['运输批次与货柜', 'Embarques']], ['schedule', ['船期与到港', 'Calendário']], ['declarations', ['需申报清单', 'Listas para declaração']], ['deliveries', ['提柜与配送结果', 'Retiradas e entregas']]]);
N('financeNav', ['财务与结算', 'Financeiro'], [['finance', ['费用与调整项', 'Custos e ajustes']], ['payments', ['收付款', 'Pagamentos']], ['settlements', ['结算与归档', 'Fechamentos']]]);
N('system', ['系统', 'Sistema'], [['admin', ['员工与角色', 'Funcionários e papéis']], ['glossary', ['业务术语表', 'Glossário']], ['permissions', ['功能权限与数据范围', 'Permissões']]]);

// ---------- 角色 ----------
const ALL = entities.map(e => e.name);
const g = (spec) => { const out = {}; for (const [name, verbs] of Object.entries(spec)) { const e = { read: true }; if (verbs.includes('c')) e.create = true; if (verbs.includes('u')) e.update = true; if (verbs.includes('d')) e.delete = true; out[name] = e; } return out; };
const readAll = () => { const out = {}; for (const n of ALL) out[n] = { read: true }; return out; };

const roles = {
  admin: { label: '超级管理员', access: '*' },
  owner: { label: '管理者 / 老板', entities: { ...readAll(), Task: { read: true, create: true, update: true }, PermissionEntry: { read: true, create: true, update: true }, GlossaryTerm: { read: true, create: true, update: true }, Customer: { read: true, create: true, update: true }, BusinessCase: { read: true, create: true, update: true }, QuoteVersion: { read: true, update: true }, Charge: { read: true, create: true, update: true }, Settlement: { read: true, create: true, update: true }, ImportOrder: { read: true, create: true, update: true }, CommunicationLog: { read: true, create: true, update: true }, IntakeDocument: { read: true, update: true }, ProductItem: { read: true, update: true }, Employee: { read: true, update: true } } },
  sales: { label: '销售 / 客户经理', entities: g({ Task: 'cu', PermissionEntry: 'r', GlossaryTerm: 'r', Customer: 'cu', IntakeDocument: 'cu', BusinessCase: 'cu', ListRevision: 'cu', ProductItem: 'cu', CommunicationLog: 'cu', QuoteVersion: 'u', ImportOrder: 'c', Employee: 'r', PortScenario: 'r', CertAsset: 'r', Payment: 'r' }), actorFields: { Customer: ['salesOwner'], BusinessCase: ['salesOwner'], CommunicationLog: ['spokenBy'] } },
  service: { label: '客服 / 运营', entities: g({ Task: 'cu', PermissionEntry: 'r', GlossaryTerm: 'r', Customer: 'u', IntakeDocument: 'cu', BusinessCase: 'r', CommunicationLog: 'cu', QuoteVersion: 'u', ImportOrder: 'r', Employee: 'r', ListRevision: 'r', DeliveryResult: 'r', Payment: 'r' }), actorFields: { CommunicationLog: ['spokenBy'] } },
  product: { label: '产品分析 / NCM', entities: g({ Task: 'cu', PermissionEntry: 'r', GlossaryTerm: 'cu', ProductItem: 'cu', CertAsset: 'cu', ListRevision: 'cu', BusinessCase: 'u', Customer: 'r', IntakeDocument: 'r', Employee: 'r', PortScenario: 'r', QuoteVersion: 'r' }) },
  quote: { label: '报价人员', entities: g({ Task: 'cu', PermissionEntry: 'r', GlossaryTerm: 'r', QuoteVersion: 'cu', PortScenario: 'cu', BusinessCase: 'u', ListRevision: 'r', ProductItem: 'r', Customer: 'r', Employee: 'r', CertAsset: 'r', ImportOrder: 'c' }) },
  logistics: { label: '物流 / 清关跟进', entities: g({ Task: 'cu', PermissionEntry: 'r', GlossaryTerm: 'r', Shipment: 'cu', DeclarationList: 'cu', DeliveryResult: 'cu', ImportOrder: 'u', ListRevision: 'r', Customer: 'r', Employee: 'r', ProductItem: 'r' }) },
  finance: { label: '财务人员', entities: g({ Task: 'cu', PermissionEntry: 'r', GlossaryTerm: 'r', Charge: 'cu', Payment: 'cu', Settlement: 'cu', ImportOrder: 'u', Customer: 'r', Employee: 'r', QuoteVersion: 'r', DeliveryResult: 'r', Shipment: 'r' }) },
};

// 自定义动作是第五种授权，四个 CRUD 动词都不蕴含它：不写 `actions` 时服务端会 403，
// 而弹窗与卡片面按同一个上界筛选，于是按钮一个都不画（本轮实测：报价员打开 QT-0016 详情，
// 「提交资料复核并通知老板」不在动作栏里）。
const COMMAND_GRANTS = {
  QuoteVersion: ['owner', 'quote', 'sales'],
  CommunicationLog: ['owner', 'sales', 'service'],
  PortScenario: ['owner', 'quote'],
  DeclarationList: ['owner', 'logistics'],
};
for (const [entity, holders] of Object.entries(COMMAND_GRANTS)) {
  for (const role of holders) {
    const grants = roles[role]?.entities;
    if (!grants) continue;
    grants[entity] = { ...(grants[entity] ?? { read: true }), actions: true, transitions: true };
  }
}

const SUBJECT = { entity: 'Employee', roleField: 'role', activeWhen: { field: 'active', values: [true] }, bindRelations: false };
for (const [key, role] of Object.entries(roles)) { if (key === 'admin') continue; role.subject = { ...SUBJECT }; }
// 销售只看自己负责的客户与业务单（PRD 3.3）：显式写表达式，其余表保持公开
roles.sales.entities.Customer = { read: 'record.salesOwner == user.subjectId', create: true, update: 'record.salesOwner == user.subjectId' };
roles.sales.entities.BusinessCase = { read: 'record.salesOwner == user.subjectId', create: true, update: 'record.salesOwner == user.subjectId' };

const payload = {
  name: 'PT COMEX 清关业务管理系统',
  subtitle: '从客户建档、收件归属、商品与 NCM 核实、码头方案与两步报价审批，到订单、货柜、需申报清单、提柜配送与结算归档的一期业务闭环',
  audience: 'tob',
  locale: 'zh-CN',
  languages: ['zh-CN', 'pt-BR'],
  currency: 'BRL',
  visualSystem: {
    colorTokens: [
      { token: 'canvas', value: '#f5f7fa' },
      { token: 'surface', value: '#ffffff' },
      { token: 'text', value: '#11253f' },
      { token: 'accent', value: '#0f6d5c' },
      { token: 'border', value: '#d5dde6' },
    ],
    typography: [
      { role: 'display', family: '"Noto Sans SC", "Source Han Sans SC", ui-sans-serif, system-ui, sans-serif' },
      { role: 'body', family: '"Noto Sans SC", "Source Han Sans SC", ui-sans-serif, system-ui, sans-serif' },
      { role: 'utility', family: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
    ],
    density: 'compact', radius: 'small',
  },
  entities,
  translations: { 'pt-BR': tr },
  integrations: [
    { id: 'ops-outbox', kind: 'mock', label: '内部消息中心（未配置外部通道时以 mock 记录并可读回）' },
  ],
  reminders: [
    { id: 'eta-approaching', entity: 'Shipment', dateField: 'eta', offsetDays: -3, integration: 'ops-outbox', title: '到港提醒：{{shipmentNo}} 预计 {{eta}} 到 {{containerNo}}', body: '船公司 {{carrier}}，提单 {{blNumber}}，请提前准备清关资料与提柜安排。', unless: { field: 'status', values: ['已到港', '甩柜'] } },
    { id: 'payment-due', entity: 'Payment', dateField: 'dueOn', offsetDays: 0, integration: 'ops-outbox', title: '付款到期：{{paymentNo}} 金额 {{amount}}', body: '款项类型 {{kind}}，到期日 {{dueOn}}，请跟进到账或付款。', unless: { field: 'status', values: ['已收款'] } },
    { id: 'payment-overdue', entity: 'Payment', dateField: 'dueOn', offsetDays: 3, integration: 'ops-outbox', title: '逾期跟进：{{paymentNo}} 已逾期 3 天', body: '金额 {{amount}}，请升级处理并记录客户答复。', unless: { field: 'status', values: ['已收款', '待退款'] } },
    { id: 'cert-expiring', entity: 'CertAsset', dateField: 'validUntil', offsetDays: -30, integration: 'ops-outbox', title: '认证到期：{{certNo}} 将于 {{validUntil}} 失效', body: '机构 {{agency}}，持证人 {{holder}}，请安排重新认证或标记不再复用。', unless: { field: 'status', values: ['已过期', '不适用'] } },
    { id: 'quote-expiring', entity: 'QuoteVersion', dateField: 'validUntil', offsetDays: -3, integration: 'ops-outbox', title: '报价即将过期：{{quoteNo}} 有效期至 {{validUntil}}', body: '客户报价 {{customerTotal}}，过期后需刷新费用来源并重出版本。', unless: { field: 'status', values: ['已被客户接受', '已过期', '已被新版本替代'] } },
    { id: 'task-due', entity: 'Task', dateField: 'dueOn', offsetDays: 0, integration: 'ops-outbox', title: '任务到期：{{title}}', body: '类型 {{kind}}，来源 {{sourceRef}}，请今日内处理或升级。', unless: { field: 'status', values: ['已完成', '已取消'] } },
  ],
  documents: [
    { id: 'declaration-list-pdf', entity: 'DeclarationList', label: '需申报清单（线下交接用）', kind: 'receipt',
      summary: [{ label: '声明', field: 'followUpNote' }],
      fields: [
        { label: '清单编号', field: 'declNo' }, { label: '正式订单', field: 'order' },
        { label: '绑定最终装箱单', field: 'listRevision' }, { label: '申报商品行数', field: 'itemCount' },
        { label: '生成日期', field: 'generatedOn' }, { label: '交接报关行', field: 'handoverTo' },
        { label: '线下交接时间', field: 'exportedAt' }, { label: '清单状态', field: 'status' },
      ] },
    { id: 'settlement-pdf', entity: 'Settlement', label: '客户结算单（按费用大类汇总）', kind: 'receipt',
      summary: [{ label: '价格来源与口径', field: 'priceSource' }],
      fields: [
        { label: '结算单号', field: 'settlementNo' }, { label: '正式订单', field: 'order' },
        { label: '原报价金额', field: 'quotedTotal', currency: 'BRL' }, { label: '实际收入合计', field: 'revenueTotal', currency: 'BRL' },
        { label: '实际与报价差异', field: 'revenueDelta', currency: 'BRL' }, { label: '已收款合计', field: 'receivedTotal', currency: 'BRL' },
        { label: '应补 / 应退', field: 'balanceDue', currency: 'BRL' },
        { label: '结算日海关实际价格', field: 'customsActualPrice', currency: 'BRL' },
        { label: '价格来源与获取时间', field: 'priceSource' }, { label: '结算日期', field: 'settledOn' },
      ] },
  ],
  actions: [
    { id: 'submit-for-review', label: '提交资料复核并通知老板', entity: 'QuoteVersion', type: 'run_workflow', workflowId: 'submit-quote-for-review' },
    { id: 'raise-conflict', label: '标记口径冲突并派单', entity: 'CommunicationLog', type: 'run_workflow', workflowId: 'raise-alignment-conflict' },
    { id: 'export-declaration', label: '导出需申报清单 PDF / Excel（线下交接）', entity: 'DeclarationList', type: 'run_workflow', workflowId: 'export-declaration-list' },
    { id: 'adopt-scenario', label: '采用此码头方案', entity: 'PortScenario', type: 'run_workflow', workflowId: 'adopt-port-scenario' },
    { id: 'reject-scenario', label: '否决此码头方案', entity: 'PortScenario', type: 'run_workflow', workflowId: 'reject-port-scenario' },
  ],
  workflows: [
    { id: 'submit-quote-for-review', label: '提交资料复核并通知老板', enabled: true,
      trigger: { type: 'record_command', entity: 'QuoteVersion', actionId: 'submit-for-review', label: '提交资料复核并通知老板' },
      steps: [
        { id: 'to-review', type: 'set_state', field: 'status', to: '待老板资料复核' },
        { id: 'tell-boss', type: 'notify', integration: 'ops-outbox', title: '待资料复核：{{quoteNo}}（客户报价 {{customerTotal}}）', body: '业务单 {{businessCase}}，本版变更原因：{{changeReason}}。资料复核通过后才进入正式报价审批。' },
      ] },
    { id: 'announce-new-case', label: '新建业务单通知老板', enabled: true,
      trigger: { type: 'record_created', entity: 'BusinessCase', phase: 'after_save' },
      steps: [{ id: 'tell-boss-new', type: 'notify', integration: 'ops-outbox', title: '新业务单：{{caseNo}} {{title}}', body: '目标进口港 {{targetPort}}，预估体积 {{expectedCbm}} CBM，建单日期 {{createdOn}}。' }] },
    { id: 'raise-alignment-conflict', label: '标记口径冲突并派单给老板', enabled: true,
      trigger: { type: 'record_command', entity: 'CommunicationLog', actionId: 'raise-conflict', label: '标记口径冲突并派单' },
      steps: [
        { id: 'mark-conflict', type: 'set_state', field: 'status', to: '口径冲突待老板定案' },
        { id: 'open-task', type: 'create_record', entity: 'Task', values: { title: '$record.summary', kind: '口径冲突处理', owner: '$record.spokenBy', customer: '$record.customer', businessCase: '$record.businessCase', sourceRef: '$record.logNo', dueOn: '$record.occurredAt', resolution: '待老板定案后回填', status: '待办' } },
        { id: 'tell-boss-conflict', type: 'notify', integration: 'ops-outbox', title: '口径冲突：{{logNo}}（{{channel}}）', body: '摘要：{{summary}}；客户要求：{{customerAsk}}。原沟通不可覆盖，请定案后由客服统一回复。' },
      ] },
    { id: 'export-declaration-list', label: '导出需申报清单并登记线下交接', enabled: true,
      trigger: { type: 'record_command', entity: 'DeclarationList', actionId: 'export-declaration', label: '导出需申报清单 PDF / Excel（线下交接）' },
      steps: [{ id: 'mark-exported', type: 'set_state', field: 'status', to: '已导出线下交接' }] },
    { id: 'adopt-port-scenario', label: '采用码头方案并冻结快照', enabled: true,
      trigger: { type: 'record_command', entity: 'PortScenario', actionId: 'adopt-scenario', label: '采用此码头方案' },
      steps: [{ id: 'mark-adopted', type: 'update_record', values: { recommended: true, chosenReason: '$record.chosenReason' } }] },
    { id: 'reject-port-scenario', label: '否决码头方案', enabled: true,
      trigger: { type: 'record_command', entity: 'PortScenario', actionId: 'reject-scenario', label: '否决此码头方案' },
      steps: [{ id: 'mark-rejected', type: 'update_record', values: { recommended: false } }] },
  ],
  queries: [
    { id: 'pending-approvals', label: '待老板处理', source: 'QuoteVersion', where: 'record.status == "待老板资料复核" || record.status == "待老板正式审批"', sort: [{ field: 'quoteNo', dir: 'asc' }] },
    { id: 'blocked-items', label: 'NCM 未确认或阻断', source: 'ProductItem', where: 'record.ncmStatus == "核实后仍无法确定" || record.ncmStatus == "认证缺失阻断"' },
    { id: 'running-orders', label: '执行中订单', source: 'ImportOrder', where: 'record.status == "执行中"' },
    { id: 'open-receivables', label: '客户待收款', source: 'Payment', where: 'record.status == "待收款" || record.status == "部分收款" || record.status == "逾期"' },
    { id: 'settled', label: '已结算 / 已归档', source: 'Settlement', where: 'record.status == "已结算" || record.status == "已归档"' },
    { id: 'open-tasks', label: '待办或处理中', source: 'Task', where: 'record.status == "待办" || record.status == "处理中" || record.status == "已升级"' },
    { id: 'overdue-payments', label: '已逾期', source: 'Payment', where: 'record.status == "逾期"' },
    { id: 'afloat', label: '在途或已装柜', source: 'Shipment', where: 'record.status == "在途" || record.status == "已装柜"' },
    { id: 'cert-blocked', label: '认证缺失阻断', source: 'ProductItem', where: 'record.ncmStatus == "认证缺失阻断"' },
  ],
  roles: { defaultRole: 'service', roles },
  views,
  navigation: nav,
  roleLandingViews: { admin: 'admin', owner: 'workbench-approvals', sales: 'business', service: 'communications', product: 'products', quote: 'quotes', logistics: 'logistics', finance: 'finance' },
  support: { notice: '内部支持：suporte@ptcomex.example.test（工作日 9:00–18:00，BRT）' },
  evalAccess: {
    passcode: 'EvalOnly!2026',
    accounts: [
      { identifier: 'eval.admin@ptcomex.example.test', role: 'admin' },
      { identifier: 'eval.owner@ptcomex.example.test', role: 'owner', subject: { entity: 'Employee', id: 'initial-employee-1' } },
      { identifier: 'eval.sales@ptcomex.example.test', role: 'sales', subject: { entity: 'Employee', id: 'initial-employee-2' } },
      { identifier: 'eval.service@ptcomex.example.test', role: 'service', subject: { entity: 'Employee', id: 'initial-employee-3' } },
      { identifier: 'eval.product@ptcomex.example.test', role: 'product', subject: { entity: 'Employee', id: 'initial-employee-4' } },
      { identifier: 'eval.quote@ptcomex.example.test', role: 'quote', subject: { entity: 'Employee', id: 'initial-employee-5' } },
      { identifier: 'eval.logistics@ptcomex.example.test', role: 'logistics', subject: { entity: 'Employee', id: 'initial-employee-6' } },
      { identifier: 'eval.finance@ptcomex.example.test', role: 'finance', subject: { entity: 'Employee', id: 'initial-employee-7' } },
    ],
  },
};
const missing = [];
const t = key => { const value = PT[key]; if (value === undefined) { missing.push(key); return key; } return value; };
tr.name = t('PT COMEX 清关业务管理系统');
tr.subtitle = 'Do cadastro do cliente e da vinculação de documentos à verificação de NCM, ao cenário portuário, à aprovação em duas etapas, ao pedido, ao contêiner, à lista para declaração, à entrega e ao fechamento com arquivamento.';
for (const entity of entities) {
  const slot = tr.entities[entity.name];
  slot.optionLabels = {};
  for (const field of entity.fields) {
    const values = Array.isArray(field.options) ? field.options.map(option => (typeof option === 'string' ? option : option.value)) : [];
    if (values.length === 0) continue;
    slot.optionLabels[field.name] = Object.fromEntries(values.map(value => [value, t(value)]));
  }
  if (Object.keys(slot.optionLabels).length === 0) delete slot.optionLabels;
}
tr.navigationGroups = Object.fromEntries([...new Set(nav.map(entry => entry.group))].map(group => [group, t(group)]));
tr.roles = Object.fromEntries(Object.keys(roles).map(id => [id, t(id)]));
tr.metrics = Object.fromEntries((views.find(view => view.type === 'Dashboard').metrics ?? []).map(metric => [metric.label, t(metric.label)]));
tr.actions = Object.fromEntries((payload.actions ?? []).map(action => [action.label, t(action.label)]));
tr.transitions = Object.fromEntries([...new Set(entities.flatMap(entity => entity.fields.flatMap(field => (field.transitions ?? []).map(edge => edge.label))))].map(label => [label, t(label)]));
tr.charts = {};
tr.reports = {};
if (missing.length > 0) { console.error('缺少葡语词条：' + [...new Set(missing)].join(' / ')); process.exit(1); }
fs.writeFileSync(process.argv[2] ?? 'payload.json', JSON.stringify(payload, null, 2));
console.log('entities', entities.length, 'views', views.length, 'nav groups', nav.length, 'fields', entities.reduce((n, e) => n + e.fields.length, 0));
