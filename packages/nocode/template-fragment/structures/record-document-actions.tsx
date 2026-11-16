import { useEffect, useState, type ReactNode } from 'react';
import { useActor } from '@/business';
import { trpc } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { CONTRACT } from './contract-i18n';
import { downloadRecordPdf, type RecordPdfInput } from './record-pdf';
import { archivalPdf } from './record-pdfa';
import { pick as t } from './copy';

async function printDocument(input: RecordPdfInput) {
  // Open synchronously from the user's click, then print the exact same PDF as
  // Download. A second HTML layout could overflow a physical label or an A4 receipt.
  const printWindow = window.open('', '_blank', 'width=900,height=700');
  if (!printWindow) throw new Error(t({"en": "Allow this print window or download the PDF.", "zh": "请允许打开打印窗口，或下载 PDF。", "ar": "اسمح بفتح نافذة الطباعة أو نزّل ملف PDF.", "de": "Erlauben Sie das Druckfenster oder laden Sie die PDF-Datei herunter.", "fr": "Autorisez cette fenêtre d’impression ou téléchargez le PDF.", "tr": "Yazdırma penceresine izin verin veya PDF dosyasını indirin.", "pt": "Permita esta janela de impressão ou baixe o PDF.", "es": "Permite esta ventana de impresión o descarga el PDF.", "it": "Consenti questa finestra di stampa oppure scarica il PDF.", "ja": "印刷ウィンドウを許可するか、PDFをダウンロードしてください。", "ko": "인쇄 창을 허용하거나 PDF를 다운로드하세요.", "id": "Izinkan jendela cetak ini atau unduh PDF.", "zh-TW": "請允許開啟列印視窗，或下載 PDF。", "in": "Izinkan jendela cetak ini atau unduh PDF."}));
  try {
    const bytes = await archivalPdf(input);
    const href = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: 'application/pdf' }));
    printWindow.addEventListener('load', () => {
      try { printWindow.focus(); printWindow.print(); } catch { /* The PDF viewer also provides its own print control. */ }
    }, { once: true });
    printWindow.location.href = href;
    window.setTimeout(() => URL.revokeObjectURL(href), 300000);
  } catch (error) { printWindow.close(); throw error; }
}

export function RecordDocumentActions({ entity, id, fallback = null, triggerLabel }: {
  entity: string; id: string; fallback?: ReactNode; triggerLabel?: string;
}) {
  const { documents } = useActor();
  const layouts = documents.filter(item => item.entity === entity);
  const [open, setOpen] = useState(false);
  const [layoutId, setLayoutId] = useState('');
  const [includeFamily, setIncludeFamily] = useState(false);
  const [title, setTitle] = useState('');
  const [footer, setFooter] = useState('');
  const [width, setWidth] = useState(210);
  const [height, setHeight] = useState(297);
  const [unit, setUnit] = useState<'mm'|'cm'>('mm');
  const [error, setError] = useState('');
  const [printing, setPrinting] = useState(false);
  const query = trpc.manusDomain.document.useQuery({ entity, id, layoutId, includeFamily }, { enabled: open && Boolean(layoutId) });
  useEffect(() => {
    setOpen(false);setLayoutId('');setFooter('');setIncludeFamily(false);setError('');
  }, [entity, id]);
  useEffect(() => {
    if (!query.data) return;
    setTitle(query.data.title);setUnit('mm');
    let saved: { width?: number; height?: number } | null = null;
    try { saved = JSON.parse(localStorage.getItem(`document-size:${CONTRACT.id}:${layoutId}`) ?? 'null'); } catch { /* Use the declared size. */ }
    const valid = saved && [saved.width, saved.height].every(value => typeof value === 'number' && Number.isFinite(value) && value >= 20 && value <= 500);
    setWidth(valid ? saved!.width! : query.data.pageMm[0]);setHeight(valid ? saved!.height! : query.data.pageMm[1]);
  }, [query.data, layoutId]);
  // A declared document is the export boundary. Do not also offer an all-fields
  // export, which can contain internal information deliberately left off the document.
  if (!layouts.length) return fallback;
  const exportReady = Boolean(query.data) && !query.isFetching && !query.isError && !printing;
  const input = (): RecordPdfInput => ({ ...query.data!, title,
    fields: [...query.data!.fields, ...(footer ? [[t({"en": "Note", "zh": "备注", "ar": "ملاحظة", "de": "Hinweis", "fr": "Note", "tr": "Not", "pt": "Observação", "es": "Nota", "it": "Nota", "ja": "備考", "ko": "메모", "id": "Catatan", "zh-TW": "備註", "in": "Catatan"}), footer] as [string,string]] : [])],
    pageMm: [width * (unit === 'cm' ? 10 : 1), height * (unit === 'cm' ? 10 : 1)] });
  return <>
    <Button type="button" variant="outline" onClick={() => { setLayoutId(layouts[0].id); setError(''); setOpen(true); }}>{triggerLabel ?? t({"en": "Receipts and labels", "zh": "凭单与标签", "ar": "الإيصالات والملصقات", "de": "Belege und Etiketten", "fr": "Reçus et étiquettes", "tr": "Makbuzlar ve etiketler", "pt": "Recibos e etiquetas", "es": "Recibos y etiquetas", "it": "Ricevute ed etichette", "ja": "帳票とラベル", "ko": "영수증 및 라벨", "id": "Kuitansi dan label", "zh-TW": "憑單與標籤", "in": "Kuitansi dan label"})}</Button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>{t({"en": "Prepare document", "zh": "准备文档", "ar": "إعداد المستند", "de": "Dokument vorbereiten", "fr": "Préparer le document", "tr": "Belgeyi hazırla", "pt": "Preparar documento", "es": "Preparar documento", "it": "Prepara documento", "ja": "文書を準備", "ko": "문서 준비", "id": "Siapkan dokumen", "zh-TW": "準備文件", "in": "Siapkan dokumen"})}</DialogTitle><DialogDescription>{t({"en": "Review the data, then download PDF or choose a printer in the print dialog.", "zh": "检查数据，然后下载 PDF 或在打印对话框中选择打印机。", "ar": "راجع البيانات، ثم نزّل PDF أو اختر الطابعة من نافذة الطباعة.", "de": "Prüfen Sie die Daten. Laden Sie dann die PDF-Datei herunter oder wählen Sie im Druckdialog einen Drucker.", "fr": "Vérifiez les données, puis téléchargez le PDF ou choisissez une imprimante dans la boîte de dialogue d’impression.", "tr": "Verileri kontrol edin, ardından PDF dosyasını indirin veya yazdırma penceresinden bir yazıcı seçin.", "pt": "Revise os dados e baixe o PDF ou escolha uma impressora na janela de impressão.", "es": "Revisa los datos y descarga el PDF o elige una impresora en el diálogo de impresión.", "it": "Controlla i dati, poi scarica il PDF o scegli una stampante nella finestra di stampa.", "ja": "データを確認してからPDFをダウンロードするか、印刷画面でプリンターを選択してください。", "ko": "데이터를 확인한 후 PDF를 다운로드하거나 인쇄 대화 상자에서 프린터를 선택하세요.", "id": "Periksa data, lalu unduh PDF atau pilih printer di dialog cetak.", "zh-TW": "檢查資料，然後下載 PDF 或在列印對話框中選擇印表機。", "in": "Periksa data, lalu unduh PDF atau pilih printer di dialog cetak."})}</DialogDescription></DialogHeader>
      <Label htmlFor="document-layout">{t({"en": "Layout", "zh": "版式", "ar": "القالب", "de": "Vorlage", "fr": "Modèle", "tr": "Şablon", "pt": "Modelo", "es": "Plantilla", "it": "Modello", "ja": "レイアウト", "ko": "레이아웃", "id": "Tata letak", "zh-TW": "版面配置", "in": "Tata letak"})}</Label>
      <select id="document-layout" className="rounded-md border bg-background p-2" value={layoutId} onChange={event => setLayoutId(event.target.value)}>{layouts.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
      {layouts.find(item => item.id === layoutId)?.familyOption && <label className="flex items-center gap-2"><input type="checkbox" checked={includeFamily} onChange={event => setIncludeFamily(event.target.checked)} />{t({"en": "Include family members", "zh": "包含家庭成员", "ar": "تضمين أفراد الأسرة", "de": "Familienmitglieder einschließen", "fr": "Inclure les membres de la famille", "tr": "Aile üyelerini dahil et", "pt": "Incluir familiares", "es": "Incluir familiares", "it": "Includi i familiari", "ja": "家族を含める", "ko": "가족 구성원 포함", "id": "Sertakan anggota keluarga", "zh-TW": "包含家庭成員", "in": "Sertakan anggota keluarga"})}</label>}
      <Label htmlFor="document-title">{t({"en": "Title", "zh": "标题", "ar": "العنوان", "de": "Titel", "fr": "Titre", "tr": "Başlık", "pt": "Título", "es": "Título", "it": "Titolo", "ja": "タイトル", "ko": "제목", "id": "Judul", "zh-TW": "標題", "in": "Judul"})}</Label><Input id="document-title" value={title} onChange={event => setTitle(event.target.value)} />
      <div className="grid grid-cols-3 gap-3"><div><Label htmlFor="document-width">{t({"en": "Width", "zh": "宽度", "ar": "العرض", "de": "Breite", "fr": "Largeur", "tr": "Genişlik", "pt": "Largura", "es": "Ancho", "it": "Larghezza", "ja": "幅", "ko": "너비", "id": "Lebar", "zh-TW": "寬度", "in": "Lebar"})}</Label><Input id="document-width" type="number" min={unit==='cm'?2:20} max={unit==='cm'?50:500} value={width} onChange={event => setWidth(Number(event.target.value))} /></div>
        <div><Label htmlFor="document-height">{t({"en": "Height", "zh": "高度", "ar": "الارتفاع", "de": "Höhe", "fr": "Hauteur", "tr": "Yükseklik", "pt": "Altura", "es": "Alto", "it": "Altezza", "ja": "高さ", "ko": "높이", "id": "Tinggi", "zh-TW": "高度", "in": "Tinggi"})}</Label><Input id="document-height" type="number" min={unit==='cm'?2:20} max={unit==='cm'?50:500} value={height} onChange={event => setHeight(Number(event.target.value))} /></div>
        <div><Label htmlFor="document-unit">{t({"en": "Unit", "zh": "单位", "ar": "الوحدة", "de": "Einheit", "fr": "Unité", "tr": "Birim", "pt": "Unidade", "es": "Unidad", "it": "Unità", "ja": "単位", "ko": "단위", "id": "Satuan", "zh-TW": "單位", "in": "Satuan"})}</Label><select id="document-unit" className="w-full rounded-md border bg-background p-2" value={unit} onChange={event => {const next=event.target.value as 'mm'|'cm';const factor=next==='cm'?.1:10;setWidth(width*factor);setHeight(height*factor);setUnit(next);}}><option value="mm">mm</option><option value="cm">cm</option></select></div></div>
      {layouts.find(item => item.id === layoutId)?.kind === 'label' && <Button type="button" variant="outline" onClick={() => {
        const mm = [width, height].map(value => value * (unit === 'cm' ? 10 : 1));
        if (!mm.every(value => Number.isFinite(value) && value >= 20 && value <= 500) || Math.max(...mm) / Math.min(...mm) > 10) { setError(t({"en": "Check the label dimensions.", "zh": "请检查标签尺寸。", "ar": "تحقق من أبعاد الملصق.", "de": "Prüfen Sie die Etikettenmaße.", "fr": "Vérifiez les dimensions de l’étiquette.", "tr": "Etiket boyutlarını kontrol edin.", "pt": "Verifique as dimensões da etiqueta.", "es": "Comprueba las dimensiones de la etiqueta.", "it": "Controlla le dimensioni dell’etichetta.", "ja": "ラベルの寸法を確認してください。", "ko": "라벨 크기를 확인하세요.", "id": "Periksa ukuran label.", "zh-TW": "請檢查標籤尺寸。", "in": "Periksa ukuran label."})); return; }
        try { localStorage.setItem(`document-size:${CONTRACT.id}:${layoutId}`, JSON.stringify({width:mm[0],height:mm[1]})); setError(t({"en": "Size saved for this browser.", "zh": "尺寸已保存到此浏览器。", "ar": "تم حفظ الحجم لهذا المتصفح.", "de": "Die Größe wurde für diesen Browser gespeichert.", "fr": "Dimensions enregistrées pour ce navigateur.", "tr": "Boyut bu tarayıcı için kaydedildi.", "pt": "Tamanho salvo neste navegador.", "es": "Tamaño guardado en este navegador.", "it": "Dimensioni salvate per questo browser.", "ja": "このブラウザーにサイズを保存しました。", "ko": "이 브라우저에 크기를 저장했습니다.", "id": "Ukuran disimpan untuk browser ini.", "zh-TW": "尺寸已儲存到此瀏覽器。", "in": "Ukuran disimpan untuk browser ini."})); }
        catch { setError(t({"en": "Could not save the size.", "zh": "无法保存尺寸。", "ar": "تعذر حفظ الحجم.", "de": "Die Größe konnte nicht gespeichert werden.", "fr": "Impossible d’enregistrer les dimensions.", "tr": "Boyut kaydedilemedi.", "pt": "Não foi possível salvar o tamanho.", "es": "No se pudo guardar el tamaño.", "it": "Impossibile salvare le dimensioni.", "ja": "サイズを保存できませんでした。", "ko": "크기를 저장할 수 없습니다.", "id": "Ukuran tidak dapat disimpan.", "zh-TW": "無法儲存尺寸。", "in": "Ukuran tidak dapat disimpan."})); }
      }}>{t({"en": "Save label size", "zh": "保存标签尺寸", "ar": "حفظ حجم الملصق", "de": "Etikettengröße speichern", "fr": "Enregistrer les dimensions", "tr": "Etiket boyutunu kaydet", "pt": "Salvar tamanho da etiqueta", "es": "Guardar tamaño de etiqueta", "it": "Salva dimensioni etichetta", "ja": "ラベルサイズを保存", "ko": "라벨 크기 저장", "id": "Simpan ukuran label", "zh-TW": "儲存標籤尺寸", "in": "Simpan ukuran label"})}</Button>}
      <Label htmlFor="document-footer">{t({"en": "Custom note", "zh": "自定义备注", "ar": "ملاحظة مخصصة", "de": "Eigener Hinweis", "fr": "Note personnalisée", "tr": "Özel not", "pt": "Observação personalizada", "es": "Nota personalizada", "it": "Nota personalizzata", "ja": "自由記入の備考", "ko": "사용자 지정 메모", "id": "Catatan khusus", "zh-TW": "自訂備註", "in": "Catatan khusus"})}</Label><Input id="document-footer" value={footer} onChange={event => setFooter(event.target.value)} />
      {query.data && <div className="max-h-64 overflow-auto rounded-md border p-3 text-sm">{query.data.fields.map(([label,value],index)=><p key={index} className="mb-2"><strong>{label}</strong>: {value}</p>)}</div>}
      {(error || query.isError) && <p role="alert" className="text-sm text-destructive">{error || (t({"en": "Could not prepare document data.", "zh": "无法准备文档数据。", "ar": "تعذر تجهيز بيانات المستند.", "de": "Die Dokumentdaten konnten nicht vorbereitet werden.", "fr": "Impossible de préparer les données du document.", "tr": "Belge verileri hazırlanamadı.", "pt": "Não foi possível preparar os dados do documento.", "es": "No se pudieron preparar los datos del documento.", "it": "Impossibile preparare i dati del documento.", "ja": "文書データを準備できませんでした。", "ko": "문서 데이터를 준비할 수 없습니다.", "id": "Data dokumen tidak dapat disiapkan.", "zh-TW": "無法準備文件資料。", "in": "Data dokumen tidak dapat disiapkan."}))}</p>}
      <div className="flex flex-wrap gap-2"><Button disabled={!exportReady} onClick={() => {if(!exportReady)return;setError('');void downloadRecordPdf(input()).catch(error=>setError(String(error.message)));}}>{t({"en": "Download PDF", "zh": "下载 PDF", "ar": "تنزيل PDF", "de": "PDF herunterladen", "fr": "Télécharger le PDF", "tr": "PDF indir", "pt": "Baixar PDF", "es": "Descargar PDF", "it": "Scarica PDF", "ja": "PDFをダウンロード", "ko": "PDF 다운로드", "id": "Unduh PDF", "zh-TW": "下載 PDF", "in": "Unduh PDF"})}</Button>
        <Button variant="outline" disabled={!exportReady} onClick={() => {if(!exportReady)return;setError('');setPrinting(true);void printDocument(input()).catch(error=>setError(error instanceof Error?error.message:String(error))).finally(()=>setPrinting(false));}}>{t({"en": "Print and select printer", "zh": "打印并选择打印机", "ar": "طباعة واختيار الطابعة", "de": "Drucken und Drucker auswählen", "fr": "Imprimer et choisir l’imprimante", "tr": "Yazdır ve yazıcı seç", "pt": "Imprimir e selecionar impressora", "es": "Imprimir y elegir impresora", "it": "Stampa e scegli stampante", "ja": "印刷してプリンターを選択", "ko": "인쇄 및 프린터 선택", "id": "Cetak dan pilih printer", "zh-TW": "列印並選擇印表機", "in": "Cetak dan pilih printer"})}</Button></div>
    </DialogContent></Dialog>
  </>;
}
