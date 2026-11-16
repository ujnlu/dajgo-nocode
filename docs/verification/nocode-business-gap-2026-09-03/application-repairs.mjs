// Declarative repair for the evaluated lab app. Does not contain accounts or data.
export function repairLabDeclaration(app) {
  const result = app.entities.find(entity => entity.name === 'Result');
  if (!result.fields.some(field => field.name === 'template')) result.fields.push({name:'template',label:'قالب النتيجة',type:'relation',relationEntity:'ResultTemplate',filledBy:'technician'});
  result.fields.find(field => field.name === 'values').templateSource = {entity:'ResultTemplate',fileField:'file',selectionField:'template'};
  const fields = app.roles.roles.technician.entities.Result.updateFields;
  if (!fields.includes('template')) fields.push('template');
  const english = app.translations['en-US'];
  english.entities.Result.fields.template = 'Result template';
  english.navigationGroups = {
    'نظرة عامة':'Overview','رعاية المرضى':'Patient care','المختبر':'Laboratory',
    'المدفوعات':'Payments','الموردون':'Suppliers','المالية':'Finance',
    'المستندات':'Documents','الإدارة':'Administration',
  };
  english.reports = {'financial-summary':{
    label:'Monthly and annual financial report',
    columns:{income:'Revenue',refunds:'Cash refunds',credits:'Retained credit',supplierCost:'Supplier cost',expenses:'Expenses',profit:'Net profit'},
    snapshots:{patientDebt:'Current patient balances',supplierDebt:'Current supplier debt'},
  }};
  const report = app.reports.find(item => item.id === 'financial-summary');
  if (!report.columns.some(column => column.key === 'supplierCost')) report.columns.splice(-1,0,{key:'supplierCost',label:'تكلفة الموردين'});
  const sizes = {'label-tube':[65,35],'label-container':[80,50],'label-slide':[70,50]};
  for (const document of app.documents) if (sizes[document.id]) document.pageMm = sizes[document.id];
  return app;
}
