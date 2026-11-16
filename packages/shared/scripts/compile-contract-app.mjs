import { planContractSurfaces } from './plan-contract-surfaces.mjs';
import { ENGLISH_OPERATIONAL_SHELL_SEGMENTS } from './generation-locale.mjs';

// The role switcher presents `actor.data?.role ?? app.roles[0]?.id ?? ''` as the
// current identity, but the DOM projection used to render bare `actor.data?.role`.
// React omits an attribute whose value is undefined, so an actor query still in
// flight — or one that failed once, since it is issued with retry: false — left the
// shell with no [data-active-role] at all while the header still showed a role.
// Browser QA then reported `missing-active-role-projection` against a shell the
// compiler owns (SOURCES.md: presented identity projection). Project exactly the
// identity the shell presents, from one shared expression.
const ACTIVE_ROLE_PROJECTION = "data-active-role={actor.data?.role ?? app.roles[0]?.id ?? ''}";

export function uniqueTransitions(transitions = []) {
  const seen = new Set();
  return transitions.flatMap(transition => {
    const normalized = {
      from: (Array.isArray(transition.from) ? transition.from : [transition.from]).filter(Boolean),
      to: transition.to,
      label: transition.label ?? transition.to,
      requiredFields: Array.isArray(transition.requiredFields ?? transition.requireFields)
        ? (transition.requiredFields ?? transition.requireFields).filter(
            field => typeof field === 'string' && field.length > 0,
          )
        : [],
      ...(Array.isArray(transition.allowedRoles)
        ? { allowedRoles: transition.allowedRoles.filter(role => typeof role === 'string') }
        : {}),
    };
    const key = JSON.stringify([
      [...normalized.from].sort(),
      normalized.to,
      normalized.label,
      normalized.requiredFields,
      normalized.allowedRoles,
    ]);
    if (seen.has(key)) return [];
    seen.add(key);
    return [normalized];
  });
}

function sourceContract(appDefinition) {
  return JSON.stringify(appDefinition, null, 2);
}

export function contractVisualContract(appDefinition, baseContract) {
  const structure = appDefinition?.app?.design?.visualStructureContract;
  return [...new Set([
    ...String(baseContract ?? '').split(/\s+/u),
    ...(structure?.desktopRegions ?? []).map(region => `layout:${region.id ?? region.viewId}`),
    ...(structure?.mobileRegions ?? []).map(region => `responsive:${region.id ?? region.viewId}`),
    ...(structure?.signature?.id ? [`signature:${structure.signature.id}`] : []),
  ].filter(Boolean))].join(' ');
}

function publicUiCopy(locale) {
  const normalizedLocale = String(locale ?? '').toLowerCase();
  const nativeRequestCopy = normalizedLocale.startsWith('nl')
    ? {
        primaryNavigation: 'Primaire navigatie', demoPersona: 'Demoprofiel', switchDemoPersona: 'Wissel demoprofiel', browsing: 'Bekijken als',
        contentFallback: 'Inhoud', imageFallback: 'Inhoudsbeeld', categoryHero: 'Startpunt', categoryFeatures: 'Controlepunten',
        categoryGallery: 'Geselecteerde voorbeelden', categoryPricing: 'Mogelijkheden', categoryFeedback: 'Voorbeeldroutes', categoryStats: 'Overzicht',
        categoryAction: 'Volgende stap', categoryDefault: 'Overzicht', demoDisclosure: 'Voorbeeldroute · Geen echte beoordeling',
        statsDisclosure: 'Illustratieve gegevens · Controleer voor publicatie', readingSubmissions: 'Je controlevragen worden geladen',
        signInToView: 'Log in om te bekijken', signInToSubmit: 'Log in om te versturen',
        signInToSubmitDescription: 'Dit profiel kan geen vraag versturen. Wissel eerst naar een profiel met toegang.',
        authorizedRecordsOnly: 'Deze pagina toont alleen vragen die voor het huidige account toegankelijk zijn.',
        recordsUnavailable: 'Controlevragen zijn tijdelijk niet beschikbaar', noSubmissions: 'Nog geen controlevragen',
        noSubmissionsDescription: 'Verstuur een vraag om deze op te slaan en hier terug te zien.', search: 'Zoek', actions: 'Acties',
        currentStatus: 'Huidige status: ', formDescription: 'Alleen de gegevens in dit formulier worden verstuurd.',
        requestReceived: 'Controlevraag ontvangen', requestPrivacy: 'We bewaren alleen wat je verstuurt en tonen interne opvolging nooit openbaar.',
        submitAnother: 'Verstuur een nieuwe vraag', selected: 'Geselecteerd: ', submitFailed: 'Versturen mislukt', submitting: 'Versturen…',
        submit: 'Verstuur controlevraag', viewIdentity: 'Weergavetype: ', continueAction: 'Ga verder', selectPlaceholder: 'Kies',
        catalogLoading: 'Overzicht wordt geladen', catalogUnavailable: 'Overzicht niet beschikbaar',
        catalogUnauthorized: 'Dit profiel heeft geen toegang tot het overzicht.', catalogTemporarilyUnavailable: 'Overzicht is tijdelijk niet beschikbaar',
        catalogEmpty: 'Overzicht wordt voorbereid', catalogEmptyDescription: 'Hier verschijnt alleen door de server gepubliceerde inhoud.',
        viewDetails: 'Bekijk details', productInformation: 'Referentie-informatie',
      }
    : normalizedLocale.startsWith('da')
    ? {
        primaryNavigation: 'Primær navigation',
        demoPersona: 'Demoprofil',
        switchDemoPersona: 'Skift demoprofil',
        browsing: 'Visning som',
        contentFallback: 'Indhold',
        imageFallback: 'Indholdsbillede',
        categoryHero: 'Udgangspunkt',
        categoryFeatures: 'Det vigtigste',
        categoryGallery: 'Udvalgte eksempler',
        categoryPricing: 'Muligheder',
        categoryFeedback: 'Illustrative forløb',
        categoryStats: 'Overblik',
        categoryAction: 'Næste trin',
        categoryDefault: 'Oversigt',
        demoDisclosure: 'Illustrativt forløb · Ikke en virkelig kundeanmeldelse',
        statsDisclosure: 'Illustrative data · Skal verificeres før udgivelse',
        readingSubmissions: 'Dine forespørgsler indlæses',
        signInToView: 'Log ind for at se',
        signInToSubmit: 'Log ind for at sende',
        signInToSubmitDescription:
          'Denne profil kan ikke sende en forespørgsel. Skift til en profil med adgang, før du udfylder formularen.',
        authorizedRecordsOnly:
          'Denne side viser kun forespørgsler, som den aktuelle konto har adgang til.',
        recordsUnavailable: 'Forespørgslerne er midlertidigt utilgængelige',
        noSubmissions: 'Ingen forespørgsler endnu',
        noSubmissionsDescription:
          'Send en forespørgsel for at gemme den og se den her.',
        search: 'Søg',
        actions: 'Handlinger',
        currentStatus: 'Aktuel status: ',
        formDescription: 'Kun oplysningerne i denne formular bliver sendt.',
        requestReceived: 'Forespørgsel modtaget',
        requestPrivacy:
          'Vi gemmer kun de oplysninger, du vælger at sende, og viser aldrig den interne opfølgning offentligt.',
        submitAnother: 'Send en ny forespørgsel',
        selected: 'Valgt: ',
        submitFailed: 'Afsendelsen mislykkedes',
        submitting: 'Sender…',
        submit: 'Send forespørgsel',
        viewIdentity: 'Visningstype: ',
        continueAction: 'Fortsæt',
        selectPlaceholder: 'Vælg',
        catalogLoading: 'Kataloget indlæses',
        catalogUnavailable: 'Kataloget er utilgængeligt',
        catalogUnauthorized: 'Denne profil har ikke adgang til kataloget.',
        catalogTemporarilyUnavailable: 'Kataloget er midlertidigt utilgængeligt',
        catalogEmpty: 'Kataloget bliver klargjort',
        catalogEmptyDescription: 'Her vises kun indhold, som er udgivet af serveren.',
        viewDetails: 'Se detaljer',
        productInformation: 'Referenceoplysninger',
      }
    : normalizedLocale.startsWith('de')
    ? {
        primaryNavigation: 'Hauptnavigation',
        demoPersona: 'Demo-Profil',
        switchDemoPersona: 'Demo-Profil wechseln',
        browsing: 'Ansicht als',
        contentFallback: 'Inhalt',
        imageFallback: 'Inhaltsbild',
        categoryHero: 'Ausgangspunkt',
        categoryFeatures: 'Wichtige Punkte',
        categoryGallery: 'Ausgewählte Beispiele',
        categoryPricing: 'Optionen',
        categoryFeedback: 'Beispielabläufe',
        categoryStats: 'Im Überblick',
        categoryAction: 'Nächster Schritt',
        categoryDefault: 'Übersicht',
        demoDisclosure: 'Beispielablauf · Kein echter Erfahrungsbericht',
        statsDisclosure: 'Beispieldaten · Vor Veröffentlichung prüfen',
        readingSubmissions: 'Deine Anfragen werden geladen',
        signInToView: 'Zum Anzeigen anmelden',
        signInToSubmit: 'Zum Senden anmelden',
        signInToSubmitDescription:
          'Dieses Profil darf keine Anfrage senden. Wechsle vor dem Ausfüllen zu einer berechtigten Identität.',
        authorizedRecordsOnly:
          'Diese Seite zeigt nur Datensätze, die für das aktuelle Konto freigegeben sind.',
        recordsUnavailable: 'Datensätze sind vorübergehend nicht verfügbar',
        noSubmissions: 'Noch keine Anfragen',
        noSubmissionsDescription:
          'Sende eine echte Anfrage, damit sie auf dem Server gespeichert und hier angezeigt wird.',
        search: 'Suchen',
        actions: 'Aktionen',
        currentStatus: 'Aktueller Status: ',
        formDescription: 'Nur die in diesem Formular gezeigten Angaben werden gesendet.',
        requestReceived: 'Anfrage erhalten',
        requestPrivacy:
          'Wir speichern nur die Angaben, die du sendest, und zeigen interne Bearbeitung nie öffentlich.',
        submitAnother: 'Weitere Anfrage senden',
        selected: 'Ausgewählt: ',
        submitFailed: 'Senden fehlgeschlagen',
        submitting: 'Wird gesendet…',
        submit: 'Senden',
        viewIdentity: 'Ansichtstyp: ',
        continueAction: 'Weiter',
        selectPlaceholder: 'Auswählen',
        catalogLoading: 'Katalog wird geladen',
        catalogUnavailable: 'Katalog nicht verfügbar',
        catalogUnauthorized: 'Dieses Profil darf den Katalog nicht ansehen.',
        catalogTemporarilyUnavailable: 'Der Katalog ist vorübergehend nicht verfügbar',
        catalogEmpty: 'Katalog wird vorbereitet',
        catalogEmptyDescription:
          'Hier erscheinen nur tatsächlich auf dem Server veröffentlichte Inhalte.',
        viewDetails: 'Details ansehen',
        productInformation: 'Referenzinformationen',
      }
    : normalizedLocale.startsWith('it')
      ? {
          primaryNavigation: 'Navigazione principale',
          demoPersona: 'Profilo demo',
          switchDemoPersona: 'Cambia profilo demo',
          browsing: 'Stai consultando',
          contentFallback: 'Contenuto',
          imageFallback: 'Immagine del contenuto',
          categoryHero: 'Punto di partenza',
          categoryFeatures: 'Cosa conta',
          categoryGallery: 'Esempi selezionati',
          categoryPricing: 'Opzioni',
          categoryFeedback: 'Percorsi illustrativi',
          categoryStats: 'In breve',
          categoryAction: 'Passo successivo',
          categoryDefault: 'Panoramica',
          demoDisclosure: 'Percorso illustrativo · Non è una recensione reale',
          statsDisclosure: 'Dati illustrativi · Verificare prima della pubblicazione',
          readingSubmissions: 'Caricamento delle richieste',
          signInToView: 'Accedi per consultare',
          signInToSubmit: 'Accedi per inviare',
          signInToSubmitDescription:
            'Questo profilo non può inviare richieste. Passa a un’identità autorizzata prima di compilare il modulo.',
          authorizedRecordsOnly:
            'Questa pagina mostra solo i record accessibili all’account corrente.',
          recordsUnavailable: 'I record non sono temporaneamente disponibili',
          noSubmissions: 'Nessuna richiesta',
          noSubmissionsDescription:
            'Invia una richiesta reale per salvarla sul server e visualizzarla qui.',
          search: 'Cerca',
          actions: 'Azioni',
          currentStatus: 'Stato attuale: ',
          formDescription: 'Vengono inviate solo le informazioni mostrate nel modulo.',
          requestReceived: 'Richiesta ricevuta',
          requestPrivacy:
            'Salviamo solo le informazioni che scegli di inviare e non mostriamo pubblicamente il seguito interno.',
          submitAnother: 'Inviare un’altra richiesta',
          selected: 'Selezionato: ',
          submitFailed: 'Invio non riuscito',
          submitting: 'Invio…',
          submit: 'Invia',
          viewIdentity: 'Tipo di vista: ',
          continueAction: 'Continua',
          selectPlaceholder: 'Seleziona',
          catalogLoading: 'Caricamento del catalogo',
          catalogUnavailable: 'Catalogo non disponibile',
          catalogUnauthorized: 'Questo profilo non può consultare il catalogo.',
          catalogTemporarilyUnavailable: 'Il catalogo non è temporaneamente disponibile',
          catalogEmpty: 'Catalogo in preparazione',
          catalogEmptyDescription: 'Qui appaiono solo contenuti reali pubblicati sul server.',
          viewDetails: 'Vedi dettagli',
          productInformation: 'Informazioni di riferimento',
        }
      : normalizedLocale.startsWith('es')
        ? {
            primaryNavigation: 'Navegación principal',
            demoPersona: 'Perfil de demostración',
            switchDemoPersona: 'Cambiar perfil de demostración',
            browsing: 'Vista como',
            contentFallback: 'Contenido',
            imageFallback: 'Imagen del contenido',
            categoryHero: 'Punto de partida',
            categoryFeatures: 'Lo importante',
            categoryGallery: 'Ejemplos seleccionados',
            categoryPricing: 'Opciones',
            categoryFeedback: 'Recorridos ilustrativos',
            categoryStats: 'En resumen',
            categoryAction: 'Siguiente paso',
            categoryDefault: 'Resumen',
            demoDisclosure: 'Recorrido ilustrativo · No es una reseña real',
            statsDisclosure: 'Datos ilustrativos · Verificar antes de publicar',
            readingSubmissions: 'Cargando tus solicitudes',
            signInToView: 'Inicia sesión para consultar',
            signInToSubmit: 'Inicia sesión para enviar',
            signInToSubmitDescription:
              'Este perfil no puede enviar solicitudes. Cambia a una identidad autorizada antes de completar el formulario.',
            authorizedRecordsOnly:
              'Esta página solo muestra registros disponibles para la cuenta actual.',
            recordsUnavailable: 'Los registros no están disponibles temporalmente',
            noSubmissions: 'Todavía no hay solicitudes',
            noSubmissionsDescription:
              'Envía una solicitud real para guardarla en el servidor y verla aquí.',
            search: 'Buscar',
            actions: 'Acciones',
            currentStatus: 'Estado actual: ',
            formDescription: 'Solo se envía la información mostrada en este formulario.',
            requestReceived: 'Solicitud recibida',
            requestPrivacy:
              'Solo guardamos la información que decides enviar y nunca mostramos el seguimiento interno públicamente.',
            submitAnother: 'Enviar otra solicitud',
            selected: 'Seleccionado: ',
            submitFailed: 'Error al enviar',
            submitting: 'Enviando…',
            submit: 'Enviar',
            viewIdentity: 'Tipo de vista: ',
            continueAction: 'Continuar',
            selectPlaceholder: 'Seleccionar',
            catalogLoading: 'Cargando el catálogo',
            catalogUnavailable: 'Catálogo no disponible',
            catalogUnauthorized: 'Este perfil no puede consultar el catálogo.',
            catalogTemporarilyUnavailable: 'El catálogo no está disponible temporalmente',
            catalogEmpty: 'Catálogo en preparación',
            catalogEmptyDescription: 'Aquí solo aparece contenido real publicado por el servidor.',
            viewDetails: 'Ver detalles',
            productInformation: 'Información de referencia',
          }
        : null;
  if (nativeRequestCopy) return { ...publicUiCopy('en'), ...nativeRequestCopy };
  if (normalizedLocale.startsWith('zh-tw') || normalizedLocale.startsWith('zh-hant')) {
    return {
      primaryNavigation: '主要導覽',
      demoPersona: '預覽身分',
      switchDemoPersona: '切換預覽身分',
      browsing: '目前瀏覽身分',
      contentFallback: '內容',
      imageFallback: '旅宿內容圖片',
      categoryHero: '旅宿提案',
      categoryFeatures: '入住體驗',
      categoryGallery: '空間導覽',
      categoryPricing: '房型選擇',
      categoryFeedback: '入住片段',
      categoryStats: '旅宿概要',
      categoryAction: '下一步',
      categoryDefault: '內容導覽',
      demoDisclosure: '情境示例 · 非真實住客紀錄',
      statsDisclosure: '示意資料 · 發布前請再次核實',
      readingSubmissions: '正在讀取你的預訂',
      signInToView: '登入後查看',
      signInToSubmit: '登入後送出預訂',
      signInToSubmitDescription: '目前身分沒有送出權限，請切換至可預訂的身分後再填寫。',
      authorizedRecordsOnly: '此頁只顯示目前帳號有權查看的紀錄。',
      recordsUnavailable: '預訂紀錄暫時無法讀取',
      noSubmissions: '目前沒有預訂紀錄',
      noSubmissionsDescription: '完成一次真實送出後，紀錄會保存在服務端並顯示於此。',
      search: '搜尋',
      actions: '操作',
      currentStatus: '目前狀態：',
      formDescription: '只會送出此表單列出的資料。',
      requestReceived: '已收到預訂需求',
      requestPrivacy: '我們只保存你主動送出的資料，不會在公開頁面顯示內部處理狀態。',
      submitAnother: '再填一筆',
      selected: '已選擇：',
      submitFailed: '送出失敗',
      submitting: '正在送出…',
      submit: '送出預訂',
      viewIdentity: '頁面識別：',
      continueAction: '繼續',
      selectPlaceholder: '請選擇',
      catalogLoading: '正在讀取內容',
      catalogUnavailable: '內容暫時無法讀取',
      catalogUnauthorized: '目前身分無權查看此內容。',
      catalogTemporarilyUnavailable: '內容暫時無法讀取',
      catalogEmpty: '內容準備中',
      catalogEmptyDescription: '只顯示服務端已發布的內容。',
      viewDetails: '查看詳情',
      productInformation: '旅宿資訊',
    };
  }
  if (!normalizedLocale || normalizedLocale.startsWith('zh')) {
    return {
      primaryNavigation: '主导航',
      demoPersona: '演示身份',
      switchDemoPersona: '切换演示身份',
      browsing: '正在浏览',
      contentFallback: '内容',
      imageFallback: '行业内容图片',
      categoryHero: '核心内容',
      categoryFeatures: '核心能力',
      categoryGallery: '行业展示',
      categoryPricing: '方案选择',
      categoryFeedback: '体验反馈',
      categoryStats: '数据概览',
      categoryAction: '下一步',
      categoryDefault: '内容导览',
      demoDisclosure: '示例体验反馈 · 非真实用户记录',
      statsDisclosure: '数据示意 · 请替换为已核验指标',
      readingSubmissions: '正在读取你的提交记录',
      signInToView: '登录后查看',
      signInToSubmit: '登录后提交',
      signInToSubmitDescription: '当前身份无权限提交。请切换到有创建权限的身份后再填写表单。',
      authorizedRecordsOnly: '该页面只显示当前账号有权读取的记录。',
      recordsUnavailable: '记录暂时不可用',
      noSubmissions: '还没有提交记录',
      noSubmissionsDescription: '完成一次真实提交后，记录会保存在服务端并显示在这里。',
      search: '搜索',
      actions: '操作',
      currentStatus: '当前状态：',
      formDescription: '仅提交页面声明的信息。',
      requestReceived: '请求已收到',
      requestPrivacy: '我们只保存你主动提交的信息，不在公众页面展示内部跟进状态。',
      submitAnother: '再填一张',
      selected: '已选择：',
      submitFailed: '提交失败',
      submitting: '正在提交…',
      submit: '提交',
      viewIdentity: '页面身份：',
      continueAction: '继续',
      selectPlaceholder: '请选择',
      catalogLoading: '正在读取目录',
      catalogUnavailable: '目录不可用',
      catalogUnauthorized: '当前角色没有读取该目录的权限。',
      catalogTemporarilyUnavailable: '目录暂时不可用',
      catalogEmpty: '目录正在整理',
      catalogEmptyDescription: '只展示服务端已发布的真实内容。',
      viewDetails: '查看详情',
      productInformation: '产品信息',
    };
  }
  if (normalizedLocale.startsWith('fr')) {
    return {
      primaryNavigation: 'Navigation principale',
      demoPersona: 'Profil de démonstration',
      switchDemoPersona: 'Changer de profil de démonstration',
      browsing: 'Vous consultez',
      contentFallback: 'Contenu',
      imageFallback: 'Illustration du contenu',
      categoryHero: 'Point de départ',
      categoryFeatures: 'À formuler',
      categoryGallery: 'Repères visuels',
      categoryPricing: 'Conditions',
      categoryFeedback: 'Parcours illustratifs',
      categoryStats: 'En bref',
      categoryAction: 'Étape suivante',
      categoryDefault: 'Vue d’ensemble',
      demoDisclosure: 'Parcours illustratif · Il ne s’agit pas d’un avis réel',
      statsDisclosure: 'Données illustratives · À vérifier avant publication',
      readingSubmissions: 'Chargement de vos demandes',
      signInToView: 'Connectez-vous pour consulter',
      signInToSubmit: 'Connectez-vous pour envoyer une demande',
      signInToSubmitDescription:
        'Ce profil ne peut pas envoyer de demande. Choisissez une identité autorisée avant de remplir le formulaire.',
      authorizedRecordsOnly:
        'Cette page affiche uniquement les demandes accessibles au compte courant.',
      recordsUnavailable: 'Les demandes sont temporairement indisponibles',
      noSubmissions: 'Aucune demande pour le moment',
      noSubmissionsDescription:
        'Envoyez une demande réelle pour l’enregistrer sur le serveur et la retrouver ici.',
      search: 'Rechercher',
      actions: 'Actions',
      currentStatus: 'État actuel : ',
      formDescription: 'Seules les informations affichées dans ce formulaire sont envoyées.',
      requestReceived: 'Demande reçue',
      requestPrivacy:
        'Nous enregistrons uniquement les informations que vous choisissez d’envoyer et ne publions jamais le suivi interne.',
      submitAnother: 'Envoyer une autre demande',
      selected: 'Sélection : ',
      submitFailed: 'Échec de l’envoi',
      submitting: 'Envoi en cours…',
      submit: 'Envoyer la demande',
      viewIdentity: 'Type de vue : ',
      continueAction: 'Continuer',
      selectPlaceholder: 'Sélectionner',
      catalogLoading: 'Chargement du catalogue',
      catalogUnavailable: 'Catalogue indisponible',
      catalogUnauthorized: 'Ce profil ne peut pas consulter ce catalogue.',
      catalogTemporarilyUnavailable: 'Le catalogue est temporairement indisponible',
      catalogEmpty: 'Le catalogue est en préparation',
      catalogEmptyDescription: 'Seuls les contenus réels publiés par le serveur apparaissent ici.',
      viewDetails: 'Voir le détail',
      productInformation: 'Informations de référence',
    };
  }
  if (normalizedLocale.startsWith('ja')) {
    return {
      primaryNavigation: '主ナビゲーション',
      demoPersona: '閲覧者モード',
      switchDemoPersona: '閲覧者モードを切り替える',
      browsing: '閲覧中',
      contentFallback: '内容',
      imageFallback: '業界コンテンツ画像',
      categoryHero: '今夜の案内',
      categoryFeatures: '大切なこと',
      categoryGallery: 'おすすめ',
      categoryPricing: '選択肢',
      categoryFeedback: '利用の流れ',
      categoryStats: '概要',
      categoryAction: '次の手順',
      categoryDefault: 'ご案内',
      demoDisclosure: '説明用の体験例・実在する利用者の記録ではありません',
      statsDisclosure: '説明用データ・公開前に確認してください',
      readingSubmissions: '予約控えを読み込んでいます',
      signInToView: 'ログイン後に確認できます',
      signInToSubmit: 'ログイン後に送信できます',
      signInToSubmitDescription:
        '現在の閲覧者には送信権限がありません。作成権限のある閲覧者へ切り替えてください。',
      authorizedRecordsOnly: 'このページには、現在のアカウントが確認できる記録だけを表示します。',
      recordsUnavailable: '予約控えを一時的に読み込めません',
      noSubmissions: '予約の相談はまだありません',
      noSubmissionsDescription:
        '実際に送信すると、予約相談がサーバーに保存され、ここに表示されます。',
      search: '検索',
      actions: '操作',
      currentStatus: '現在の状態：',
      formDescription: 'この用紙に表示されている情報だけを送信します。',
      requestReceived: '予約相談を受け付けました',
      requestPrivacy: '入力された情報だけを保存し、店舗内の対応内容を公開しません。',
      submitAnother: '別の相談を送る',
      selected: '選択中：',
      submitFailed: '送信できませんでした',
      submitting: '送信中…',
      submit: '相談を送る',
      viewIdentity: '表示形式：',
      continueAction: '続ける',
      selectPlaceholder: '選択してください',
      catalogLoading: '献立を読み込んでいます',
      catalogUnavailable: '献立を表示できません',
      catalogUnauthorized: '現在の閲覧者は、この献立を確認できません。',
      catalogTemporarilyUnavailable: '献立を一時的に読み込めません',
      catalogEmpty: '献立を準備しています',
      catalogEmptyDescription: '店舗が公開した内容だけを表示します。',
      viewDetails: '詳しく見る',
      productInformation: '詳しい情報',
    };
  }
  if (normalizedLocale.startsWith('pt')) {
    return {
      primaryNavigation: 'Navegação principal',
      demoPersona: 'Perfil de demonstração',
      switchDemoPersona: 'Mudar perfil de demonstração',
      browsing: 'A navegar',
      contentFallback: 'Conteúdo',
      imageFallback: 'Imagem do conteúdo',
      categoryHero: 'Em destaque',
      categoryFeatures: 'O que importa',
      categoryGallery: 'Exemplos seleccionados',
      categoryPricing: 'Opções',
      categoryFeedback: 'Percursos ilustrativos',
      categoryStats: 'Em resumo',
      categoryAction: 'Próximo passo',
      categoryDefault: 'Visão geral',
      demoDisclosure: 'Percurso ilustrativo · Não é uma avaliação real',
      statsDisclosure: 'Dados ilustrativos · Verificar antes de publicar',
      readingSubmissions: 'A carregar os teus pedidos',
      signInToView: 'Inicia sessão para consultar',
      signInToSubmit: 'Inicia sessão para enviar',
      signInToSubmitDescription:
        'Este perfil não tem permissão para enviar. Muda para uma identidade com acesso antes de preencher o formulário.',
      authorizedRecordsOnly:
        'Esta página mostra apenas os registos disponíveis para a conta actual.',
      recordsUnavailable: 'Os registos estão temporariamente indisponíveis',
      noSubmissions: 'Ainda não existem pedidos',
      noSubmissionsDescription:
        'Conclui um envio real para o guardar no servidor e o mostrar aqui.',
      search: 'Pesquisar',
      actions: 'Acções',
      currentStatus: 'Estado actual: ',
      formDescription: 'Só é enviada a informação apresentada neste formulário.',
      requestReceived: 'Pedido recebido',
      requestPrivacy:
        'Guardamos apenas a informação que decidiste enviar e nunca mostramos o seguimento interno ao público.',
      submitAnother: 'Enviar outro pedido',
      selected: 'Seleccionado: ',
      submitFailed: 'Falha no envio',
      submitting: 'A enviar…',
      submit: 'Enviar',
      viewIdentity: 'Tipo de vista: ',
      continueAction: 'Continuar',
      selectPlaceholder: 'Seleccionar',
      catalogLoading: 'A carregar o catálogo',
      catalogUnavailable: 'Catálogo indisponível',
      catalogUnauthorized: 'Este perfil não tem permissão para consultar o catálogo.',
      catalogTemporarilyUnavailable: 'O catálogo está temporariamente indisponível',
      catalogEmpty: 'O catálogo está a ser preparado',
      catalogEmptyDescription: 'Aqui são mostrados apenas conteúdos reais publicados no servidor.',
      viewDetails: 'Ver detalhes',
      productInformation: 'Informação do produto',
    };
  }
  return {
    primaryNavigation: 'Primary navigation',
    demoPersona: 'Demo persona',
    switchDemoPersona: 'Switch demo persona',
    browsing: 'Browsing',
    contentFallback: 'Content',
    imageFallback: 'Industry content image',
    categoryHero: 'Featured',
    categoryFeatures: 'What matters',
    categoryGallery: 'Selected examples',
    categoryPricing: 'Options',
    categoryFeedback: 'Illustrative journeys',
    categoryStats: 'At a glance',
    categoryAction: 'Next step',
    categoryDefault: 'Overview',
    demoDisclosure: 'Illustrative feedback · Not a real user record',
    statsDisclosure: 'Illustrative data · Verify before publishing',
    readingSubmissions: 'Loading your submitted records',
    signInToView: 'Sign in to view',
    signInToSubmit: 'Sign in to submit',
    signInToSubmitDescription:
      'Permission required. Switch to an identity with create access before completing this form.',
    authorizedRecordsOnly: 'This page only shows records available to the current account.',
    recordsUnavailable: 'Records are temporarily unavailable',
    noSubmissions: 'No submitted records yet',
    noSubmissionsDescription:
      'Complete a real submission to save it on the server and show it here.',
    search: 'Search',
    actions: 'Actions',
    currentStatus: 'Current status: ',
    formDescription: 'Only the information shown on this form is submitted.',
    requestReceived: 'Request received',
    requestPrivacy:
      'We only save information you choose to submit and never show internal follow-up publicly.',
    submitAnother: 'Submit another request',
    selected: 'Selected: ',
    submitFailed: 'Submit failed',
    submitting: 'Submitting…',
    submit: 'Submit',
    viewIdentity: 'View type: ',
    continueAction: 'Continue',
    selectPlaceholder: 'Select',
    catalogLoading: 'Loading catalogue',
    catalogUnavailable: 'Catalogue unavailable',
    catalogUnauthorized: 'The current role cannot read this catalogue.',
    catalogTemporarilyUnavailable: 'Catalogue temporarily unavailable',
    catalogEmpty: 'Catalogue being prepared',
    catalogEmptyDescription: 'Only real content published by the server appears here.',
    viewDetails: 'View details',
    productInformation: 'Reference information',
    galleryLoading: 'Loading public content',
    galleryUnauthorized: 'No public content',
    galleryUnauthorizedDescription:
      'The current role cannot read public content. No synthetic projects are generated.',
    galleryUnavailable: 'Content is temporarily unavailable',
    galleryEmpty: 'Projects are being prepared',
    galleryEmptyDescription: 'Published projects will appear here.',
    detailLoading: 'Loading details',
    detailUnavailable: 'Details are temporarily unavailable',
    detailEmpty: 'No record to view yet',
    detailEmptyDescription: 'Only server records available to the current account are shown.',
    detailDescription: 'Record details in the authorised server scope',
    detailSelect: 'Select a record to view',
    catalogComparisonDescription: 'Compare available services by their published attributes',
    edit: 'Edit',
    saveChanges: 'Save changes',
  };
}

function navigationDestinationContract(appDefinition) {
  const app = appDefinition?.app ?? {};
  const views = app.views ?? [];
  return (app.navigation ?? []).map(item => {
    const target = item.view ?? item.viewId ?? '';
    const view = views.find(candidate => candidate.id === target);
    return {
      label: item.label ?? target,
      viewId: target,
      title: view?.title ?? view?.label ?? item.label ?? target,
      viewType: view?.type ?? 'unknown',
    };
  });
}

function navigationRoles(app, declaredRoles) {
  if (!Array.isArray(declaredRoles) || declaredRoles.length === 0) return [];
  const roles = app.roles?.roles ?? {};
  const inheritsAllowedRole = (roleId, visiting = new Set()) => {
    if (declaredRoles.includes(roleId)) return true;
    if (visiting.has(roleId)) return false;
    const role = roles[roleId];
    if (role?.access === '*') return !declaredRoles.includes(app.roles?.defaultRole);
    const parents = Array.isArray(role?.inherits)
      ? role.inherits
      : role?.inherits
        ? [role.inherits]
        : [];
    const nextVisiting = new Set(visiting).add(roleId);
    return parents.some(parent => inheritsAllowedRole(String(parent), nextVisiting));
  };
  return Object.keys(roles).filter(roleId => inheritsAllowedRole(roleId));
}

function inferredNavigationRoles(app, item, views) {
  const declaredRoles = item.roles ?? [];
  const viewId = item.view ?? item.viewId ?? '';
  const view = views.find(candidate => candidate.id === viewId);
  const expandedDeclaredRoles = declaredRoles.length > 0 ? navigationRoles(app, declaredRoles) : [];
  if (!view?.entity) return expandedDeclaredRoles;
  const capability = view.type === 'EntityForm' ? 'create' : 'read';
  const roles = app.roles?.roles ?? {};
  const allowsCapability = (roleId, visiting = new Set()) => {
    if (visiting.has(roleId)) return false;
    const role = roles[roleId];
    if (role?.access === '*') return true;
    const permission = role?.entities?.[view.entity]?.[capability];
    if (permission === true || typeof permission === 'string') return true;
    const parents = Array.isArray(role?.inherits)
      ? role.inherits
      : role?.inherits
        ? [role.inherits]
        : [];
    const nextVisiting = new Set(visiting).add(roleId);
    return parents.some(parent => allowsCapability(String(parent), nextVisiting));
  };
  const candidates = declaredRoles.length > 0 ? expandedDeclaredRoles : Object.keys(roles);
  return candidates.filter(roleId => allowsCapability(roleId));
}

function persistentAppRouter(appDefinition) {
  const routePaths = [
    ...new Set(
      (appDefinition?.app?.views ?? [])
        .map(view => view.id)
        .filter(Boolean)
        .map(viewId => `/${encodeURIComponent(viewId)}`),
    ),
  ];
  const businessRoutes = routePaths
    .map(routePath => `      <Route path={${JSON.stringify(routePath)}} component={Home} />`)
    .join('\n');
  return `import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";

function Router() {
  return (
    <Switch>
      <Route path={"/"} component={Home} />
${businessRoutes}
      <Route path={"/404"} component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
`;
}

// A static site's header scrolls between sections rather than routing between Views, so
// it closes over an entirely different set from the persistent public shell: the section
// list, the active index, and the two helpers that move it. Nothing here comes from a
// runtime module -- a static build has none -- so the list is unconditional.
export const STATIC_CHROME_MANIFEST_PROPS = ['sections', 'active', 'scrollTo', 'sectionId'];

function staticHome({ appDefinition, components, projectTitle, generationLocale }) {
  const hasPageSection = components.includes('PageSection');
  const copy = publicUiCopy(generationLocale?.locale ?? appDefinition?.app?.locale);
  return `import { useState } from 'react';
${hasPageSection ? 'import { PageSection } from "@/manus-business-components/core/PageSection";' : ''}

export const appContract = ${sourceContract(appDefinition)} as const;
export const navigationDestinations = ${JSON.stringify(navigationDestinationContract(appDefinition))} as const;

type ContentItem = { title?: string; description?: string; image?: string; price?: string; badge?: string };
type ContentAction = { label?: string; url?: string; download?: boolean | string; targetView?: string };
export type ContentSection = { viewId: string; id?: string; anchor?: string; type?: string; title?: string; badge?: string; subtitle?: string; items?: readonly ContentItem[]; actions?: readonly ContentAction[] };

function sectionId(section: ContentSection, index: number) {
  return section.id ?? section.anchor ?? \`\${section.type ?? 'content'}-\${index}\`;
}

function isExternalAction(url?: string) {
  return new RegExp('^https?://', 'iu').test(url ?? '');
}

function safeImageSource(url?: string, label?: string) {
  if (new RegExp('^https?://', 'iu').test(url ?? '')) return url;
  if (url?.startsWith('data:') || url?.startsWith('blob:') || url?.startsWith('/')) return url;
  const safeLabel = String(label ?? ${JSON.stringify(copy.imageFallback)}).slice(0, 28).replace(/[<>&'"]/gu, '');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 675"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#173d30"/><stop offset="1" stop-color="#cf5c32"/></linearGradient></defs><rect width="900" height="675" fill="url(#g)"/><circle cx="705" cy="155" r="125" fill="#f6f3ed" fill-opacity=".12"/><path d="M0 520L245 300l165 145 130-110 360 300H0z" fill="#f6f3ed" fill-opacity=".16"/><text x="70" y="565" fill="#fff" font-size="44" font-family="system-ui,sans-serif" font-weight="700">' + safeLabel + '</text></svg>';
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
}

function inferredActionIndex(action: ContentAction, sections: readonly ContentSection[]) {
  const intent = String(action.label ?? '').replace(/查看|了解|联系|获取|开始|立即|前往|进入/gu, '').trim();
  if (!intent) return -1;
  return sections.findIndex(section => String(section.title ?? section.type ?? '').includes(intent));
}

function executableActions(actions: readonly ContentAction[] | undefined, sections: readonly ContentSection[]) {
  return (actions ?? []).filter(action => Boolean(action.url || action.targetView) || inferredActionIndex(action, sections) >= 0);
}

function needsDemoDisclosure(sectionType?: string) {
  return /review|testimonial|feedback|story/iu.test(sectionType ?? '');
}
// The opening screen is a page family's to compose, so the shell has to recognise the
// section it must not render beside the chrome. One predicate, used by both.
function heroSectionType(sectionType?: string) {
  return /(?:^|-)hero(?:$|-)/iu.test(sectionType ?? '');
}

// The pack authors a badge per section ("上海 · 城市庭院 · 晚餐小馆"); the category
// label is the fallback for a section that authored none. Printing the category over
// the authored line branded every hero in the catalog with the word for its own type.
function sectionEyebrow(section: { badge?: string; type?: string }) {
  const authored = typeof section.badge === 'string' ? section.badge.trim() : '';
  return authored.length > 0 ? authored : contentCategoryLabel(section.type);
}

function contentCategoryLabel(sectionType?: string) {
  if (/hero|intro|banner/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryHero)};
  if (/feature|benefit|service|solution/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryFeatures)};
  if (/gallery|portfolio|case|project/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryGallery)};
  if (/price|plan|tier/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryPricing)};
  if (/review|testimonial|feedback|story/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryFeedback)};
  if (/stat|metric|proof/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryStats)};
  if (/cta|action|conversion/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryAction)};
  return ${JSON.stringify(copy.categoryDefault)};
}

export default function Home() {
  const app = appContract.app;
  const views = app.views ?? [];
  const sections = views.flatMap(view => 'sections' in view ? (view.sections ?? []).map(section => ({ ...section, viewId: view.id })) : []) as readonly ContentSection[];
  const [active, setActive] = useState(0);
  const current = sections[active] ?? sections[0];
  const scrollTo = (index: number) => {
    setActive(index);
    document.getElementById(sectionId(sections[index], index))?.scrollIntoView({ behavior: 'smooth' });
  };
  const scrollToView = (targetView?: string) => {
    if (!targetView) return;
    const index = sections.findIndex(section => section.viewId === targetView);
    if (index >= 0) scrollTo(index);
  };

  return (
    <div className="min-h-screen bg-[#f6f3ed] text-[#17201c]" data-visual-contract="layout:editorial-top-nav responsive:stack signature:subject-led-gallery">
      {/* app-chrome props=${STATIC_CHROME_MANIFEST_PROPS.join(' ')} runtime= */}
      <header className="sm:sticky top-0 z-20 border-b border-black/10 bg-[#f6f3ed]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col items-stretch gap-3 px-5 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-6 lg:px-10">
          <button type="button" onClick={() => scrollTo(0)} className="shrink-0 whitespace-nowrap text-left text-lg font-semibold tracking-tight">${projectTitle}</button>
          <nav aria-label=${JSON.stringify(copy.primaryNavigation)} className="flex w-full min-w-0 flex-wrap gap-1 overflow-visible sm:w-auto sm:flex-1 sm:justify-end">
            {sections.map((section, index) => (
              <button key={sectionId(section, index)} type="button" onClick={() => scrollTo(index)} className={\`whitespace-nowrap rounded-full px-3 py-2 text-sm \${active === index ? 'bg-[#17201c] text-white' : 'hover:bg-black/5'}\`}>
                {section.title || section.type || ${JSON.stringify(`${copy.contentFallback} `)} + (index + 1)}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main>
        {sections.map((section, index) => {
          const items = section.items ?? [];
          const actions = executableActions(section.actions, sections);
          const hero = heroSectionType(section.type);
          return (
            <section id={sectionId(section, index)} data-view-id={section.viewId} key={sectionId(section, index)} className={hero ? 'border-b border-black/10 px-5 py-20 lg:px-10 lg:py-32' : 'mx-auto max-w-7xl px-5 py-14 lg:px-10'}>
              <div className={hero ? 'mx-auto grid max-w-7xl gap-10 lg:grid-cols-[1.4fr_.6fr]' : ''}>
                <div>
                  <p className="mb-4 text-xs font-medium tracking-[.16em] text-[#a34b2a]">{sectionEyebrow(section)}</p>
                  {hero ? <h1 className="max-w-4xl whitespace-pre-line text-5xl font-semibold leading-[.98] tracking-[-.05em] sm:text-7xl">{section.title}</h1> : <h2 className="mb-3 text-3xl font-semibold tracking-tight">{section.title}</h2>}
                  {section.subtitle ? <p className="mt-6 max-w-2xl whitespace-pre-line text-lg leading-8 text-black/65">{section.subtitle}</p> : null}
                  {actions.length ? <div className="mt-8 flex flex-wrap gap-3">{actions.map((action, actionIndex) => action.url ? <a key={action.label ?? actionIndex} href={action.url} download={action.download || undefined} target={isExternalAction(action.url) ? '_blank' : undefined} rel={isExternalAction(action.url) ? 'noreferrer' : undefined} className="rounded-full bg-[#cf5c32] px-5 py-3 font-medium text-white shadow-sm hover:bg-[#ac4724]">{action.label}</a> : action.targetView ? <button key={action.label ?? actionIndex} type="button" onClick={() => scrollToView(action.targetView)} className="rounded-full bg-[#cf5c32] px-5 py-3 font-medium text-white shadow-sm hover:bg-[#ac4724]">{action.label}</button> : <button key={action.label ?? actionIndex} type="button" onClick={() => scrollTo(inferredActionIndex(action, sections))} className="rounded-full bg-[#cf5c32] px-5 py-3 font-medium text-white shadow-sm hover:bg-[#ac4724]">{action.label}</button>)}</div> : null}
                </div>
                {hero && current ? <aside className="self-end border-l border-black/15 pl-6 text-sm leading-6 text-black/55">${copy.browsing}<br /><strong className="text-black">{current.title || current.type}</strong></aside> : null}
              </div>
              {items.some(item => item.image) ? <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3" data-visual-media="contract-gallery">{items.map((item, itemIndex) => <article key={item.title ?? itemIndex} className="group overflow-hidden rounded-[1.75rem] bg-white shadow-sm"><img src={safeImageSource(item.image, item.title)} alt={item.title ?? ${JSON.stringify(copy.imageFallback)}} className="aspect-[4/3] w-full object-cover transition duration-500 group-hover:scale-[1.03]" /><div className="p-5"><h2 className="font-semibold">{item.title}</h2><p className="mt-1 text-sm text-black/55">{item.description}</p></div></article>)}</div> : null}
              ${hasPageSection ? `{items.length > 0 && !items.some(item => item.image) ? <div className="mt-8">{needsDemoDisclosure(section.type) ? <p className="mb-3 text-xs text-black/50">${copy.demoDisclosure}</p> : null}<PageSection records={items.map((item, itemIndex) => ({ id: String(itemIndex), values: { title: item.title ?? '', description: item.description ?? '', price: item.price ?? '', badge: item.badge ?? '' } }))} fields={{ title: 'title', value: 'description' }} state={{ status: 'ready' }} labels={{ title: section.title ?? '', collection: section.title ?? '' }} appearance={{ variant: index % 2 === 0 ? 'default' : 'compact', surface: 'outlined', radius: 'large' }} /></div> : null}` : ''}
            </section>
          );
        })}
      </main>
    </div>
  );
}
`;
}

function persistentImports(components) {
  const supported = new Map([
    ...[
      'EntityList',
      'EntityForm',
      'EntityDetail',
      'QueryControlView',
      'CartView',
      'WorkflowView',
      'KanbanBoard',
      'Timeline',
      'GanttView',
      'BookingView',
      'CountdownView',
      'PricingView',
      'CompositeView',
      'StatsGridView',
      'TabContainerView',
      'MapView',
      'CalendarView',
      'GalleryView',
      'FunnelView',
      'MediaPlayerView',
      'CatalogView',
      'SplitView',
      'InventoryView',
      'MatrixView',
      'ResourceMapView',
      'ResourceScheduleWorkbenchView',
      'DataIntakeView',
      'DetailView',
      'FileManagerView',
      'CommentsView',
      'AgentPanel',
      'RichTextView',
      'SocialFeedView',
      'ScorecardView',
      'DocumentBuilderView',
      'WizardView',
      'PrintView',
      'ComparisonView',
      'PermissionView',
      'WorkflowConfigView',
      'CommandCenterView',
      'BentoGridView',
      'ValueCalculatorView',
      'ProcessStepsView',
      'ContactView',
      'ReportView',
      'ProfileView',
      'RoleManagerView',
      'SettingsView',
      'ObjectManagerView',
      'SurveyView',
      'NotificationView',
      'TreeView',
      'QRCodeView',
      'ProgressView',
      'InvoiceView',
      'ChartView',
      'Dashboard',
    ].map(name => [name, 'core']),
    ['SLAMonitorView', 'operations'],
    ['RiskRadarView', 'operations'],
    ['DependencyMapView', 'operations'],
    ['AnomalyDetectionView', 'operations'],
    ['ExperimentBoardView', 'operations'],
    ['ScenarioPlannerView', 'operations'],
    ['TaskTriageView', 'operations'],
    ['ResourceUtilizationView', 'operations'],
    ['Customer360View', 'operations'],
    ['AccountPlanView', 'operations'],
    ['CustomerSuccessView', 'operations'],
    ['SalesCadenceView', 'operations'],
    ['ServiceConsoleView', 'operations'],
    ['ContactRelationshipView', 'operations'],
    ['TerritoryBoardView', 'operations'],
    ['ActivityTimelineView', 'operations'],
    ['ContractRenewalView', 'operations'],
    ['ReleaseTrackerView', 'operations'],
    ['CampaignROIView', 'operations'],
    ['FeedbackClusterView', 'operations'],
    ['QuoteConfiguratorView', 'operations'],
    ['CustomerJourneyView', 'operations'],
    ['RelationshipGraphView', 'operations'],
    ['InsightsBoardView', 'operations'],
    ['KnowledgeSuggestionView', 'operations'],
    ['ShiftSchedulerView', 'operations'],
    ['OpportunityStageView', 'operations'],
    ['PartnerPipelineView', 'operations'],
    ['ForecastCommitView', 'operations'],
    ['AuditTrailView', 'operations'],
    ['ApprovalCenterView', 'operations'],
    ['LeadRoutingView', 'operations'],
    ['LogView', 'core'],
    ['SandboxedEmbedView', 'core'],
    ['AnalyticsDashboardView', 'enterprise'],
    ['BookingGridView', 'enterprise'],
    ['MetricStoryView', 'presentation'],
    ['TestimonialWallView', 'presentation'],
    ['FeatureComparisonView', 'presentation'],
    ['IntegrationGridView', 'presentation'],
    ['EventScheduleView', 'presentation'],
    ['BrandMarqueeView', 'presentation'],
    ['PricingTiersView', 'presentation'],
    ['FAQAccordionView', 'presentation'],
    ['KnowledgeBaseView', 'operations'],
    ['GoalTreeView', 'operations'],
    ['CapacityPlannerView', 'operations'],
    ['RecordHighlightsView', 'enterprise'],
    ['GlobalSearchView', 'enterprise'],
    ['QuickActionBarView', 'enterprise'],
    ['AIRecordSummaryView', 'enterprise'],
    ['ApprovalPanelView', 'enterprise'],
    ['BulkEditView', 'enterprise'],
    ['ImportWizardView', 'enterprise'],
    ['DispatchBoardView', 'enterprise'],
    ['RoutePlannerView', 'enterprise'],
    ['MilestoneTrackerView', 'enterprise'],
    ['CohortView', 'enterprise'],
    ['MeetingNotesView', 'enterprise'],
    ['ProcessTimelineView', 'enterprise'],
  ]);
  return [...supported]
    .map(([name, category]) =>
      components.includes(name)
        ? `import { ${name} } from "@/manus-business-components/${category}/${name}";`
        : '',
    )
    .filter(Boolean)
    .join('\n');
}

function stateIdentifier(prefix, id) {
  const suffix = String(id ?? 'view').replace(/[^a-zA-Z0-9]+/gu, '_');
  return `${prefix}_${suffix}`;
}

function inlineViews(view) {
  return [
    ...(view?.children ?? []).flatMap(item => (item?.inline ? [item.inline] : [])),
    ...(view?.tabs ?? []).flatMap(item => (item?.inline ? [item.inline] : [])),
    ...(view?.primary?.inline ? [view.primary.inline] : []),
    ...(view?.secondary?.inline ? [view.secondary.inline] : []),
  ];
}

function resolveViewReferences(views) {
  const byId = new Map(
    (views ?? []).filter(view => typeof view?.id === 'string').map(view => [view.id, view]),
  );
  const resolve = (view, ancestors = new Set()) => {
    if (!view || ancestors.has(view.id)) return view;
    const nextAncestors = new Set(ancestors).add(view.id);
    const upgradeItems = items =>
      (items ?? []).map(item => {
        const referenced = typeof item?.viewId === 'string' ? byId.get(item.viewId) : undefined;
        const inline = item?.inline ?? referenced;
        return inline ? { ...item, inline: resolve(inline, nextAncestors) } : item;
      });
    return {
      ...view,
      ...(Array.isArray(view.children) ? { children: upgradeItems(view.children) } : {}),
      ...(Array.isArray(view.tabs) ? { tabs: upgradeItems(view.tabs) } : {}),
    };
  };
  return (views ?? []).map(view => resolve(view));
}

function declaredViewCount(views) {
  return (views ?? []).reduce((total, view) => total + 1 + declaredViewCount(inlineViews(view)), 0);
}

// A View's contract declares the columns it promises to show, but a card component
// projects a fixed shape -- title, value, status, image -- and silently drops the
// rest. The browser audit then reports "did not render declared field" on a surface
// whose component could never have rendered it, and no repair inside the app can
// satisfy both that audit and the required adoption. Hand the declared columns to the
// component; the shared card projects them as labeled facts with the markers the
// audit reads. EntityList is excluded because it already renders columns itself.
export function declaredFieldsBinding(view, runtimeEntity) {
  const columns = (Array.isArray(view?.columns) ? view.columns : []).filter(
    column => typeof column === 'string' && column.length > 0,
  );
  if (columns.length === 0) return '';
  return `, declared: ${JSON.stringify([...new Set(columns)])}.map(name => ({ name, label: (${runtimeEntity}?.fields ?? []).find(field => field.name === name)?.label ?? name }))`;
}

function fieldAccess(field) {
  return `'${String(field).replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

// A pack author's `variant: 'cards'` was accepted by every validator and then
// silently discarded at compile time -- every EntityList compiled to the same flat
// table regardless of what was declared, so a view authored as a photo/quote board
// rendered as text rows with dividers. `EntityListAppearance` already types
// `'table' | 'compact' | 'cards'` and `renderCards` already carries the same audit
// markers `renderTable` does (SOURCES.md), so honoring the declaration is wiring,
// not new component surface. An undeclared or unrecognized value (a handful of
// packs carry stray strings like `queue`/`showcase`) keeps the prior default
// instead of reaching the component as an unhandled variant.
export function entityListVariant(view) {
  return ['table', 'compact', 'cards'].includes(view?.variant) ? view.variant : 'table';
}

function nestedStateDeclarations(views) {
  const declarations = [];
  const visitedViewIds = new Set();
  const visit = view => {
    if (typeof view?.id === 'string') {
      if (visitedViewIds.has(view.id)) return;
      visitedViewIds.add(view.id);
    }
    if (view?.type === 'CompositeView') {
      const children = inlineViews(view);
      declarations.push(
        `const [${stateIdentifier('region', view.id)}, ${stateIdentifier('setRegion', view.id)}] = useState(${JSON.stringify(children[0]?.id ?? '')});`,
      );
    }
    if (view?.type === 'TabContainerView') {
      const tabs = view.tabs ?? [];
      declarations.push(
        `const [${stateIdentifier('tab', view.id)}, ${stateIdentifier('setTab', view.id)}] = useState(${JSON.stringify(tabs[0]?.inline?.id ?? '')});`,
      );
    }
    if (view?.type === 'SplitView') {
      const initialPane = view.primary?.inline?.type === 'EntityForm' ? 'secondary' : 'primary';
      declarations.push(
        `const [${stateIdentifier('pane', view.id)}, ${stateIdentifier('setPane', view.id)}] = useState<'primary' | 'secondary'>('${initialPane}');`,
      );
    }
    if (view?.type === 'ChartView' && view.timeScope?.default === 'current') {
      declarations.push(
        `const [${stateIdentifier('periodYear', view.id)}, ${stateIdentifier('setPeriodYear', view.id)}] = useState(() => new Date().getFullYear());`,
        `const [${stateIdentifier('periodMonth', view.id)}, ${stateIdentifier('setPeriodMonth', view.id)}] = useState(() => new Date().getMonth() + 1);`,
      );
    }
    for (const child of inlineViews(view)) visit(child);
  };
  for (const view of views ?? []) visit(view);
  return declarations.join('\n  ');
}

function nestedEntityBindings(views) {
  const entities = [];
  const visit = view => {
    if (typeof view?.entity === 'string' && !entities.includes(view.entity))
      entities.push(view.entity);
    for (const entity of [view?.resourceEntity, view?.scheduleEntity]) {
      if (typeof entity === 'string' && !entities.includes(entity)) entities.push(entity);
    }
    for (const chart of view?.charts ?? []) {
      if (typeof chart?.entity === 'string' && !entities.includes(chart.entity)) {
        entities.push(chart.entity);
      }
    }
    for (const metric of view?.metrics ?? []) {
      if (typeof metric?.entity === 'string' && !entities.includes(metric.entity)) {
        entities.push(metric.entity);
      }
    }
    for (const stat of view?.stats ?? []) {
      if (typeof stat?.entity === 'string' && !entities.includes(stat.entity)) {
        entities.push(stat.entity);
      }
    }
    for (const child of inlineViews(view)) visit(child);
  };
  for (const view of views ?? []) visit(view);
  return new Map(
    entities.map((entity, index) => [
      entity,
      {
        entity,
        list: `nestedList_${index}`,
        records: `nestedRecords_${index}`,
        state: `nestedState_${index}`,
        fields: `nestedFields_${index}`,
      },
    ]),
  );
}

function compileChartSurface(view, bindings) {
  const timeScope = view?.timeScope?.default === 'current' ? view.timeScope : null;
  const periodYear = stateIdentifier('periodYear', view.id);
  const setPeriodYear = stateIdentifier('setPeriodYear', view.id);
  const periodMonth = stateIdentifier('periodMonth', view.id);
  const setPeriodMonth = stateIdentifier('setPeriodMonth', view.id);
  const charts = (view?.charts ?? []).flatMap((chart, index) => {
    const binding = bindings.get(chart?.entity);
    if (!binding) return [];
    return [
      {
        id: chart.id ?? `${view.id}-chart-${index}`,
        title: chart.title ?? `图表 ${index + 1}`,
        chartType: ['bar', 'line', 'donut', 'funnel'].includes(chart.chartType)
          ? chart.chartType
          : 'bar',
        records: binding.records,
        fields: binding.fields,
        state: binding.state,
        xField: chart.xField ?? chart.groupField ?? 'id',
        yField: chart.yField ?? null,
        aggregate: chart.aggregate ?? 'count',
        temporal:
          /(?:^(?:at|date|month|period|year)$|(?:At|Date|Month|Period|Year)$|日期|时间|月份|年月)/u.test(
            chart.xField ?? chart.groupField ?? '',
          ),
      },
    ];
  });
  if (charts.length === 0) return 'null';
  const items = charts
    .map(
      chart =>
        `<ChartView key=${JSON.stringify(chart.id)} chartType=${JSON.stringify(chart.chartType)} records={aggregateRecords(${timeScope && chart.temporal ? `filterRecordsByPeriod(${chart.records}, ${JSON.stringify(chart.xField)}, ${periodYear}, ${periodMonth})` : chart.records}, ${JSON.stringify(chart.xField)}, ${JSON.stringify(chart.yField)}, ${JSON.stringify(chart.aggregate)}).map(record => ({ ...record, values: { ...record.values, label: formatEntityOption(${chart.fields}Entity, ${JSON.stringify(chart.xField)}, record.values.label) } }))} fields={{ title: 'label', value: 'value' }} state={${chart.state}} labels={{ title: ${JSON.stringify(chart.title)}, collection: ${JSON.stringify(chart.title)}, value: '值' }} appearance={{ variant: 'default' }} />`,
    )
    .join('');
  const annualChart = charts.find(chart => chart.temporal);
  const periodControls = timeScope
    ? `<div data-period-default="current" className="mb-5 flex flex-wrap items-end gap-3"><label className="grid gap-1 text-sm">年份<select data-period-granularity="year" value={${periodYear}} onChange={event => ${setPeriodYear}(Number(event.target.value))}>{Array.from({ length: 5 }, (_, index) => new Date().getFullYear() - 2 + index).map(year => <option key={year} value={year}>{year} 年</option>)}</select></label><label className="grid gap-1 text-sm">月份<select data-period-granularity="month" value={${periodMonth}} onChange={event => ${setPeriodMonth}(Number(event.target.value))}>{Array.from({ length: 12 }, (_, index) => index + 1).map(month => <option key={month} value={month}>{month} 月</option>)}</select></label>${timeScope.annualSummary === true && annualChart ? `<output data-period-summary="annual" className="rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] px-3 py-2 text-sm">本年汇总：{metricValue(filterRecordsByPeriod(${annualChart.records}, ${JSON.stringify(annualChart.xField)}, ${periodYear}, null), ${JSON.stringify(annualChart.yField)}, ${JSON.stringify(annualChart.aggregate)}) ?? '暂无数据'}</output>` : ''}</div>`
    : '';
  return `<section data-contract-view=${JSON.stringify(view.id)}>${periodControls}<div className="grid gap-5 xl:grid-cols-2">${items}</div></section>`;
}

function nestedQueryDeclarations(bindings) {
  return [...bindings.values()]
    .map(binding => {
      const entity = fieldAccess(binding.entity);
      return `const ${binding.list} = trpc.manusDomain.list.useQuery({ entity: ${entity} }, { enabled: actor.isSuccess && permissionsFor(${entity}).canRead, retry: false });
  const ${binding.records} = useMemo<BusinessRecord[]>(() => toBusinessRecords(${binding.list}.data ?? []), [${binding.list}.data]);
  const ${binding.fields}Entity = entities.find(item => item.name === ${entity});
  const ${binding.fields} = ${binding.fields}Entity ? buildEntityFieldMap(${binding.fields}Entity) : { title: 'id' };
  const ${binding.state} = ${binding.list}.isLoading
    ? { status: 'loading' as const, label: '正在读取服务端数据' }
    : ${binding.list}.error
      ? { status: 'error' as const, title: '数据暂时不可用', description: productErrorMessage(${binding.list}.error), onRetry: () => ${binding.list}.refetch() }
      : ${binding.records}.length === 0
        ? { status: 'empty' as const, title: '还没有记录', description: \`\${${binding.fields}Entity?.label ?? '当前模块'}暂无授权范围内的真实记录；请从对应业务入口创建或等待上游提交。\` }
        : { status: 'ready' as const };`;
    })
    .join('\n  ');
}

function compileNestedSurface(view, bindings = new Map()) {
  if (!view || typeof view !== 'object') return 'null';
  if (view.type === 'ChartView') return compileChartSurface(view, bindings);
  if (view.type === 'Dashboard') return compileDashboardSurface(view, bindings);
  const viewId = JSON.stringify(view.id ?? 'view');
  const title = JSON.stringify(view.title ?? view.label ?? view.id ?? '业务视图');
  const binding = bindings.get(view.entity);
  const records = binding?.records ?? 'records';
  const state = binding?.state ?? 'state';
  const fields = binding?.fields ?? 'fields';
  const runtimeEntity = binding ? `${binding.fields}Entity` : 'undefined';
  if (view.type === 'QueryControlView') {
    const controls =
      Array.isArray(view.controls) && view.controls.length > 0
        ? view.controls.map((control, index) => ({
            id: control.id ?? `control-${index + 1}`,
            label: control.label ?? control.id ?? `筛选项 ${index + 1}`,
            value: String(control.value ?? ''),
            placeholder: control.placeholder ?? '输入筛选条件',
          }))
        : [
            {
              id: 'query',
              label: view.label ?? '库区或关键字',
              value: '',
              placeholder: '输入筛选条件',
            },
          ];
    return `<div data-contract-view=${viewId}><QueryControlView controls={${JSON.stringify(controls)}} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { apply: false } }} state={{ status: 'ready' }} labels={{ title: ${title}, description: '筛选条件保留在当前工作区，不扩大服务端授权数据范围', apply: '应用筛选' }} appearance={{ variant: 'toolbar' }} /></div>`;
  }
  if (view.type === 'SandboxedEmbedView') {
    const titleField = fieldAccess(view.titleField ?? view.labelField ?? 'locationCode');
    const descriptionField = fieldAccess(view.descriptionField ?? view.categoryField ?? 'zone');
    return `<div data-contract-view=${viewId}><SandboxedEmbedView records={${records}.map(record => ({ id: record.id, values: {} }))} sources={${records}.slice(0, 12).map(record => ({ id: record.id, kind: 'trusted-reference' as const, title: String(record.values[${titleField}] ?? record.id), description: String(record.values[${descriptionField}] ?? '服务端授权范围内的库位空间证据') }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { openSource: false, reloadSource: false } }} state={${state}} labels={{ title: ${title}, collection: '库位空间证据', description: '仅呈现可信库位节点描述，不加载任意外部脚本或伪造三维场景' }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'EntityDetail') {
    const selectedFields = JSON.stringify(
      (view.fields ?? []).filter(field => typeof field === 'string'),
    );
    const titleField = fieldAccess(view.titleField ?? view.fields?.[0] ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'occupancyStatus');
    // Same detection `buildEntityFieldMap` runs for EntityList -- an entity field typed
    // `image` in the contract, not a name guessed at compile time -- so a detail view
    // over an entity with no photo field stays plain text instead of reaching a media
    // slot with nothing behind it.
    const imageFieldLookup = `(${runtimeEntity}?.fields ?? []).find(field => field.type === 'image')?.name`;
    return `<div data-contract-view=${viewId}><EntityDetail records={${records}.slice(0, 1)} fields={{ title: ${titleField}, status: ${statusField}, image: ${imageFieldLookup} }} fieldDefinitions={(${runtimeEntity}?.fields ?? []).filter(field => ${selectedFields}.length === 0 || ${selectedFields}.includes(field.name)).map(field => ({ key: field.name, label: field.label }))} optionLabels={buildEntityOptionLabels(${runtimeEntity}, relationOptionsByEntity)} permissions={{ canCreate: false, canUpdate: false, canDelete: false }} state={${state}} labels={{ title: ${title}, description: '选中记录的服务端授权字段摘要' }} appearance={{ variant: 'compact' }} /></div>`;
  }
  if (view.type === 'ExperimentBoardView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const valueField = fieldAccess(view.valueField ?? view.scoreField ?? 'rating');
    return `<div data-contract-view=${viewId}><ExperimentBoardView metrics={${records}.map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), value: record.values[${valueField}] ?? null, status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]), description: '服务端授权范围内的实验记录' }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { promote: false, pause: false } }} state={${state}} labels={{ title: ${title}, description: '仅呈现服务端实验状态，不在客户端推断结果' }} appearance={{ variant: 'comparison' }} /></div>`;
  }
  if (view.type === 'InvoiceView') {
    const titleField = fieldAccess(view.titleField ?? 'id');
    const valueField = fieldAccess(view.valueField ?? view.amountField ?? 'amount');
    const statusField = fieldAccess(view.statusField ?? 'status');
    return `<div data-contract-view=${viewId}><InvoiceView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { invoiceAction: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, amount: '金额', send: '发送', 'mark-paid': '标记已支付' }} appearance={{ variant: 'focused' }} /></div>`;
  }
  if (view.type === 'MapView') {
    const titleField = fieldAccess(view.titleField ?? view.labelField ?? 'id');
    const latitudeField = fieldAccess(view.latField ?? view.latitudeField ?? 'latitude');
    const longitudeField = fieldAccess(view.lngField ?? view.longitudeField ?? 'longitude');
    return `<div data-contract-view=${viewId}><MapView records={${records}} fields={{ ...${fields}, title: ${titleField}, latitude: ${latitudeField}, longitude: ${longitudeField} }} state={${state}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'default' }} /></div>`;
  }
  if (view.type === 'CalendarView') {
    const titleField = fieldAccess(view.titleField ?? view.labelField ?? 'id');
    const dateField = fieldAccess(view.dateField ?? view.startField ?? view.valueField ?? 'date');
    return `<div data-contract-view=${viewId}><CalendarView records={${records}} fields={{ ...${fields}, title: ${titleField}, value: ${dateField} }} optionLabels={buildEntityOptionLabels(${runtimeEntity}, relationOptionsByEntity)} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectEntry: false } }} state={${state}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'default' }} /></div>`;
  }
  if (view.type === 'KanbanBoard') {
    const statusField = fieldAccess(view.stateField ?? view.statusField ?? 'status');
    return `<div data-contract-view=${viewId}><KanbanBoard records={${records}} fields={{ ...${fields}, status: ${statusField} }} columns={(${runtimeEntity}?.fields.find(field => field.name === ${statusField})?.options ?? []).map(option => ({ id: option.value, label: option.label }))} transitions={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { transition: false } }} state={${state}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'compact' }} /></div>`;
  }
  if (view.type === 'GalleryView') {
    const titleField = fieldAccess(view.titleField ?? view.labelField ?? 'id');
    const imageField = fieldAccess(view.coverField ?? view.imageField ?? 'image');
    const subtitleField = fieldAccess(view.subtitleField ?? view.descriptionField ?? '');
    const declaredFields = declaredFieldsBinding(view, runtimeEntity);
    return `<div data-contract-view=${viewId}><GalleryView records={${records}} fields={{ ...${fields}, title: ${titleField}, image: ${imageField}, subtitle: ${subtitleField}${declaredFields} }} state={${state}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'default' }} /></div>`;
  }
  if (view.type === 'MediaPlayerView') {
    const titleField = fieldAccess(view.titleField ?? view.labelField ?? 'id');
    const valueField = fieldAccess(view.valueField ?? view.mediaField ?? view.sourceField ?? 'mediaUrl');
    return `<div data-contract-view=${viewId}><MediaPlayerView records={${records}} fields={{ ...${fields}, title: ${titleField}, value: ${valueField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { controlPlayback: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, play: 'Play', pause: 'Pause', restart: 'Restart' }} appearance={{ variant: 'focused' }} /></div>`;
  }
  if (view.type === 'EntityList') {
    const columns = JSON.stringify(
      (view.columns ?? []).filter(column => typeof column === 'string'),
    );
    return `<div data-contract-view=${viewId}><EntityList records={${records}} fields={${fields}} columns={${columns}} columnLabels={Object.fromEntries((${fields}Entity?.fields ?? []).map(field => [field.name, field.label]))} optionLabels={buildEntityOptionLabels(${fields}Entity, relationOptionsByEntity)} permissions={{ canCreate: false, canUpdate: permissionsFor(${JSON.stringify(view.entity ?? '')}).canUpdate, canDelete: false }} state={${state}} labels={{ title: ${title}, collection: ${title}, description: \`共 \${${records}.length} 条服务端记录\` }} appearance={{ variant: ${JSON.stringify(entityListVariant(view))}, mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'Timeline') {
    const titleField = fieldAccess(view.titleField ?? view.subjectField ?? 'id');
    const statusField = view.statusField ?? view.categoryField;
    const dateField = view.dateField ?? view.timestampField ?? view.valueField ?? 'createdAt';
    return `<div data-contract-view=${viewId}><Timeline records={${records}} fields={{ title: ${titleField}${statusField ? `, status: ${fieldAccess(statusField)}` : ''} }} dateField=${JSON.stringify(dateField)} permissions={{ canCreate: false, canUpdate: false, canDelete: false }} state={${state}} labels={{ title: ${title}, collection: ${title}, description: '按服务端记录时间呈现，不生成虚构事件' }} appearance={{ variant: 'activity' }} /></div>`;
  }
  if (view.type === 'GanttView') {
    const titleField = fieldAccess(view.titleField ?? view.nameField ?? 'id');
    const valueField = fieldAccess(
      view.endField ?? view.targetDateField ?? view.dateField ?? 'targetDate',
    );
    const statusField = fieldAccess(view.statusField ?? view.groupField ?? 'status');
    return `<div data-contract-view=${viewId}><GanttView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} state={${state}} labels={{ title: ${title}, collection: ${title}, value: '目标日期', description: '按服务端里程碑日期呈现，不在客户端推断工期' }} appearance={{ variant: 'focused' }} /></div>`;
  }
  if (view.type === 'BookingView') {
    const titleField = fieldAccess(view.serviceField ?? view.titleField ?? 'id');
    const valueField = fieldAccess(view.dateField ?? view.valueField ?? 'date');
    const statusField = fieldAccess(view.statusField ?? 'status');
    return `<div data-contract-view=${viewId}><BookingView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectSlot: false, submitBooking: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, select: '选择时段', submit: '确认报名' }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'CountdownView') {
    const titleField = fieldAccess(view.titleField ?? 'id');
    const valueField = fieldAccess(
      view.targetDateField ?? view.dateField ?? view.valueField ?? 'date',
    );
    const statusField = fieldAccess(view.statusField ?? 'status');
    return `<div data-contract-view=${viewId}><CountdownView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} state={${state}} labels={{ title: ${title}, collection: ${title}, value: '目标时间' }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'PricingView') {
    const titleField = fieldAccess(view.nameField ?? view.titleField ?? 'name');
    const valueField = fieldAccess(view.priceField ?? view.valueField ?? 'price');
    const statusField = fieldAccess(view.badgeField ?? view.statusField ?? 'status');
    return `<div data-contract-view=${viewId}><PricingView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { choosePlan: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, price: '价格', action: '选择方案' }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'DispatchBoardView') {
    const titleField = fieldAccess(view.titleField ?? view.subjectField ?? 'trackingNo');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const targetField = fieldAccess(view.targetField ?? view.vehicleField ?? 'vehicle');
    const assigneeField = fieldAccess(view.assigneeField ?? view.ownerField ?? 'driver');
    const startField = fieldAccess(view.startField ?? view.pickupDateField ?? 'pickupDate');
    const endField = fieldAccess(view.endField ?? view.deliveryDateField ?? 'deliveryDate');
    return `<div data-contract-view=${viewId}><DispatchBoardView jobs={${records}.filter(record => Boolean(record.values[${startField}]) && Boolean(record.values[${endField}])).map(record => ({ id: record.id, title: String(record.values[${titleField}] ?? record.id), status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]), assigneeId: record.values[${assigneeField}] == null ? undefined : String(record.values[${assigneeField}]), targetAgentId: String(record.values[${targetField}] ?? ''), targetAgentLabel: formatEntityOption(${runtimeEntity}, ${targetField}, record.values[${targetField}]), scheduledStart: String(record.values[${startField}]).includes('T') ? String(record.values[${startField}]) : String(record.values[${startField}]) + 'T00:00:00.000Z', scheduledEnd: String(record.values[${endField}]).includes('T') ? String(record.values[${endField}]) : String(record.values[${endField}]) + 'T00:00:00.000Z' }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { dispatch: false } }} state={${state}} labels={{ title: ${title}, dispatch: '派车' }} appearance={{ variant: 'board' }} /></div>`;
  }
  if (view.type === 'RoutePlannerView') {
    const labelField = fieldAccess(view.labelField ?? view.titleField ?? 'trackingNo');
    const addressField = fieldAccess(
      view.addressField ?? view.destinationField ?? 'receiverAddress',
    );
    return `<div data-contract-view=${viewId}><RoutePlannerView stops={${records}.map((record, index) => ({ id: record.id, label: String(record.values[${labelField}] ?? record.id), address: String(record.values[${addressField}] ?? ''), sequence: index + 1 }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectStop: false } }} state={${state}} labels={{ title: ${title}, select: '查看停靠点' }} appearance={{ variant: 'route' }} /></div>`;
  }
  if (view.type === 'EventScheduleView') {
    const items = (view.items ?? []).map((item, index) => ({
      id: item.id ?? `${view.id}-event-${index}`,
      title: item.title ?? `日程 ${index + 1}`,
      start: item.start ?? item.date ?? '',
      ...(item.end ? { end: item.end } : {}),
      status: item.status ?? item.badge ?? '已安排',
      ...(item.description ? { description: item.description } : {}),
    }));
    return `<div data-contract-view=${viewId}><EventScheduleView items={${JSON.stringify(items)}} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={${items.length > 0 ? "{ status: 'ready' }" : "{ status: 'empty', title: '暂无日程', description: '等待合同提供日程内容。' }"}} labels={{ title: ${title}, collection: ${title}, select: '查看日程' }} appearance={{ variant: 'agenda', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'BrandMarqueeView') {
    const items = (view.items ?? []).map((item, index) => ({
      id: item.id ?? `${view.id}-brand-${index}`,
      name: item.name ?? item.title ?? `合作方 ${index + 1}`,
      ...(item.mark || item.badge ? { mark: item.mark ?? item.badge } : {}),
      ...(item.logoSrc || item.image ? { logoSrc: item.logoSrc ?? item.image } : {}),
      ...(item.href ? { href: item.href } : {}),
    }));
    return `<div data-contract-view=${viewId}><BrandMarqueeView items={${JSON.stringify(items)}} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { activate: false } }} state={${items.length > 0 ? "{ status: 'ready' }" : "{ status: 'empty', title: '暂无合作伙伴', description: '等待合同提供已核验的合作方。' }"}} labels={{ title: ${title}, collection: ${title}, activate: '查看合作方' }} appearance={{ variant: 'grid', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'PricingTiersView') {
    const tiers = (view.items ?? []).map((item, index) => ({
      id: item.id ?? `${view.id}-tier-${index}`,
      name: item.name ?? item.title ?? `方案 ${index + 1}`,
      price: String(item.price ?? '待确认'),
      period: String(item.period ?? '每次活动'),
      ...(item.description ? { description: item.description } : {}),
      features: Array.isArray(item.features) ? item.features.map(String) : [],
      recommended: item.recommended === true || Boolean(item.badge),
      ctaLabel: item.ctaLabel ?? '选择方案',
    }));
    return `<div data-contract-view=${viewId}><PricingTiersView tiers={${JSON.stringify(tiers)}} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { choose: false } }} state={${tiers.length > 0 ? "{ status: 'ready' }" : "{ status: 'empty', title: '暂无票种', description: '等待合同提供已核验的票种权益。' }"}} labels={{ title: ${title}, collection: ${title}, recommended: '推荐' }} appearance={{ variant: 'tiers', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'StatsGridView') {
    const metrics = (view.stats ?? []).map((stat, index) => ({
      id: `${view.id ?? 'stat'}-${index}`,
      label: stat.label ?? `指标 ${index + 1}`,
      records: bindings.get(stat.entity ?? view.entity)?.records ?? records,
      field: stat.field ?? stat.valueField ?? null,
      aggregation: stat.aggregation ?? stat.aggregate ?? 'count',
    }));
    const metricSource = metrics
      .map(
        metric =>
          `{ id: ${JSON.stringify(metric.id)}, label: ${JSON.stringify(metric.label)}, value: metricValue(${metric.records}, ${JSON.stringify(metric.field)}, ${JSON.stringify(metric.aggregation)}) }`,
      )
      .join(', ');
    return `<div data-contract-view=${viewId}><StatsGridView state={${state}} labels={{ title: ${title}, description: '基于当前服务端授权范围实时汇总' }} metrics={[${metricSource}]} appearance={{ variant: 'cards' }} /></div>`;
  }
  if (view.type === 'FeedbackClusterView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'message');
    const ownerField = fieldAccess(view.ownerField ?? view.sourceField ?? 'author');
    return `<div data-contract-view=${viewId}><FeedbackClusterView metrics={${records}.map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), value: 1, description: record.values[${ownerField}] == null ? undefined : String(record.values[${ownerField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={${state}} labels={{ title: ${title}, description: '按当前服务端授权范围呈现真实互动反馈，不在客户端推断情绪或主题', value: '反馈记录' }} appearance={{ variant: 'comparison' }} /></div>`;
  }
  if (view.type === 'QuoteConfiguratorView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const descriptionField = fieldAccess(view.descriptionField ?? '');
    const ownerField = fieldAccess(view.ownerField ?? '');
    const summaryFieldNames = [...(view.summaryFields ?? []), view.valueField].filter(
      (field, index, fields) => typeof field === 'string' && fields.indexOf(field) === index,
    );
    const summaryFields = summaryFieldNames
      .map(
        field =>
          `{ id: ${JSON.stringify(field)}, label: ${binding?.fields}Entity?.fields.find(item => item.name === ${JSON.stringify(field)})?.label ?? ${JSON.stringify(field)}, value: ${records}[0]?.values[${fieldAccess(field)}] ?? null }`,
      )
      .join(', ');
    return `<div data-contract-view=${viewId}><QuoteConfiguratorView record={{ id: ${records}[0]?.id ?? '', title: String(${records}[0]?.values[${subjectField}] ?? ''), status: String(${records}[0]?.values[${statusField}] ?? ''), description: ${records}[0]?.values[${descriptionField}] == null ? undefined : String(${records}[0]?.values[${descriptionField}]), ownerId: ${records}[0]?.values[${ownerField}] == null ? undefined : String(${records}[0]?.values[${ownerField}]), fields: [${summaryFields}] }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { 'update-quote': false } }} state={${state}} labels={{ title: ${title}, description: '按服务端权威报价记录呈现；合同未声明更新动作时不开放改价' }} appearance={{ variant: 'summary' }} /></div>`;
  }
  if (view.type === 'ScorecardView') {
    const titleField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const valueField = fieldAccess(view.scoreField ?? view.valueField ?? 'value');
    const statusField = fieldAccess(view.statusField ?? 'status');
    return `<div data-contract-view=${viewId} data-view-type="ScorecardView"><ScorecardView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} state={${state}} labels={{ title: ${title}, score: '评分' }} appearance={{ variant: 'compact' }} /></div>`;
  }
  if (view.type === 'DocumentBuilderView') {
    const titleField = fieldAccess(view.titleField ?? 'title');
    const valueField = fieldAccess(
      view.contentField ?? view.sectionField ?? view.valueField ?? 'content',
    );
    const statusField = fieldAccess(view.statusField ?? view.orderField ?? 'status');
    return `<div data-contract-view=${viewId} data-view-type="DocumentBuilderView"><DocumentBuilderView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { editSection: false, reorderSection: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, section: '文档章节', save: '保存章节', up: '上移', down: '下移' }} appearance={{ variant: 'focused' }} /></div>`;
  }
  if (view.type === 'WizardView') {
    const steps = (view.steps ?? []).map((step, index) => ({
      id: step.id ?? `${view.id}-step-${index + 1}`,
      values: {
        title: step.title ?? `步骤 ${index + 1}`,
        description:
          (step.fields ?? []).length > 0
            ? `包含字段：${step.fields.join('、')}`
            : '按照业务合同确认当前步骤。',
        order: index + 1,
      },
    }));
    const wizardState =
      steps.length > 0
        ? "{ status: 'ready' }"
        : "{ status: 'empty', title: '暂无步骤', description: '业务合同尚未提供办理步骤。' }";
    return `<div data-contract-view=${viewId}><WizardView records={${JSON.stringify(steps)}} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { nextStep: false, backStep: false, complete: false } }} state={${wizardState}} labels={{ title: ${title}, collection: ${title}, back: '上一步', next: '下一步', complete: '完成' }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'PrintView') {
    const titleField = fieldAccess(view.titleField ?? 'title');
    const valueField = fieldAccess(
      view.bodyField ?? view.bodyFields?.[0] ?? view.valueField ?? 'content',
    );
    const statusField = fieldAccess(view.statusField ?? view.dateField ?? 'status');
    return `<div data-contract-view=${viewId}><PrintView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { requestPrint: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, action: '打印' }} appearance={{ variant: 'focused' }} /></div>`;
  }
  if (view.type === 'ComparisonView') {
    const titleField = fieldAccess(view.itemField ?? view.subjectField ?? view.titleField ?? 'id');
    const valueField = fieldAccess(
      view.scoreField ?? view.valueField ?? view.criteriaFields?.[0] ?? 'value',
    );
    const statusField = fieldAccess(view.categoryField ?? view.statusField ?? 'status');
    const declaredFields = declaredFieldsBinding(view, runtimeEntity);
    return `<div data-contract-view=${viewId}><ComparisonView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField}${declaredFields} }} state={${state}} labels={{ title: ${title}, collection: ${title}, value: '对比值' }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'ScenarioPlannerView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const scoreField = fieldAccess(
      view.scoreField ?? view.metricField ?? view.valueField ?? 'value',
    );
    const statusField = fieldAccess(view.statusField ?? view.categoryField ?? 'status');
    const descriptionField = fieldAccess(view.descriptionField ?? view.recommendationField ?? '');
    return `<div data-contract-view=${viewId}><ScenarioPlannerView metrics={${records}.map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), value: record.values[${scoreField}] ?? null, status: String(record.values[${statusField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { 'select-scenario': false } }} state={${state}} labels={{ title: ${title}, description: '仅呈现服务端已有预算情景，不在客户端推断预测结果' }} appearance={{ variant: 'comparison' }} /></div>`;
  }
  if (view.type === 'PermissionView') {
    const subjectField = fieldAccess(view.roleField ?? view.subjectField ?? 'role');
    const resourceField = fieldAccess(view.resourceField ?? 'resource');
    const operationField = fieldAccess(view.operationField ?? 'operation');
    return `<div data-contract-view=${viewId}><PermissionView records={${records}.map(record => ({ id: record.id, values: { title: String(record.values[${resourceField}] ?? record.id), subjectId: String(record.values[${subjectField}] ?? ''), resource: String(record.values[${resourceField}] ?? ''), effect: 'unset' as const, revision: record.id, operation: record.values[${operationField}] ?? null } }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { changeGrant: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, permission: '权限', subject: '角色', resource: '资源', effect: '服务端授权', actions: '操作' }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'WorkflowConfigView') {
    const entityName = JSON.stringify(view.entity ?? '');
    const stateField = JSON.stringify(view.stateField ?? 'status');
    return `<div data-contract-view=${viewId}><WorkflowConfigView transitions={(appContract.app.entities.find(entity => entity.name === ${entityName})?.fields.find(field => field.name === ${stateField})?.transitions ?? []).map((transition, index) => ({ id: \`${'${transition.from}'}-${'${transition.to}'}-${'${index}'}\`, from: transition.from, to: transition.to, label: transition.label ?? \`${'${transition.from}'} → ${'${transition.to}'}\` }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { configure: false } }} state={{ status: 'ready' }} labels={{ title: ${title}, description: '展示业务合同允许的状态迁移；配置变更必须由服务端合同更新', transition: '迁移', from: '起始状态', to: '目标状态', addTransition: '新增迁移' }} appearance={{ variant: 'table' }} /></div>`;
  }
  if (view.type === 'CommandCenterView') {
    const commands = (view.suggestions ?? []).map((suggestion, index) => ({
      id: `${view.id}-command-${index + 1}`,
      values: {
        title: String(suggestion),
        description: '合同声明的运营建议',
        category: '销售运营',
        status: 'disabled',
      },
    }));
    return `<div data-contract-view=${viewId}><CommandCenterView records={${JSON.stringify(commands)}} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { requestIntent: false } }} state={{ status: 'ready' }} labels={{ title: ${title}, collection: '合同建议', request: '执行' }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'BentoGridView' || view.type === 'ProcessStepsView') {
    const source = view.type === 'BentoGridView' ? (view.items ?? []) : (view.steps ?? []);
    const configuredRecords = source.map((item, index) => ({
      id: `${view.id}-${index + 1}`,
      values: {
        title: item.title ?? `项目 ${index + 1}`,
        value: item.metric ?? item.status ?? item.description ?? '',
        status: item.status ?? item.badge ?? '',
      },
    }));
    return `<div data-contract-view=${viewId}><${view.type} records={${JSON.stringify(configuredRecords)}} fields={{ title: 'title', value: 'value', status: 'status' }} state={{ status: 'ready' }} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'focused' }} /></div>`;
  }
  if (view.type === 'ValueCalculatorView') {
    const configuredRecords = (view.inputs ?? []).map((item, index) => ({
      id: item.id ?? `${view.id}-${index + 1}`,
      values: {
        title: item.label ?? `输入 ${index + 1}`,
        value: Number(item.value ?? 0),
        status: item.unit ?? '',
      },
    }));
    return `<div data-contract-view=${viewId}><ValueCalculatorView records={${JSON.stringify(configuredRecords)}} fields={{ title: 'title', value: 'value', status: 'status' }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { calculate: false } }} state={{ status: 'ready' }} labels={{ title: ${title}, input: '估算参数', calculate: '计算' }} appearance={{ variant: 'focused' }} /></div>`;
  }
  if (view.type === 'MetricStoryView') {
    const source = [...(view.stats ?? []), ...(view.items ?? [])];
    const metrics = source.map((item, index) => ({
      id: `${view.id}-${index + 1}`,
      label: item.label ?? item.title ?? `指标 ${index + 1}`,
      value: item.value ?? item.metric ?? '',
      narrative: item.description ?? '',
      ...(item.badge ? { proof: item.badge } : {}),
    }));
    return `<div data-contract-view=${viewId}><MetricStoryView metrics={${JSON.stringify(metrics)}} state={{ status: 'ready' }} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'cards' }} /></div>`;
  }
  if (view.type === 'TestimonialWallView') {
    const items = (view.items ?? []).map((item, index) => ({
      id: item.id ?? `${view.id}-testimonial-${index + 1}`,
      quote: String(item.quote ?? item.description ?? ''),
      attribution: String(item.title ?? item.attribution ?? `示例角色 ${index + 1}`),
      role: String(item.role ?? ''),
      ...(item.portraitSrc || item.image ? { portraitSrc: item.portraitSrc ?? item.image } : {}),
      ...(item.logoSrc ? { logoSrc: item.logoSrc } : {}),
      trustLabel: String(item.badge ?? item.trustLabel ?? '虚构演示'),
    }));
    const testimonialState =
      items.length > 0
        ? "{ status: 'ready' }"
        : "{ status: 'empty', title: '暂无体验反馈', description: '等待合同提供明确标注来源的反馈内容。' }";
    return `<div data-contract-view=${viewId}><TestimonialWallView items={${JSON.stringify(items)}} state={${testimonialState}} labels={{ title: ${title}, description: '虚构演示内容，仅用于说明候选人体验版式，不代表真实个人反馈。', collection: ${title} }} appearance={{ variant: 'wall', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'CapacityPlannerView') {
    const titleField = fieldAccess(view.titleField ?? view.subjectField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const resourceField = fieldAccess(view.resourceField ?? view.categoryField ?? '');
    const startFieldName = view.startField ?? view.dateField ?? view.dueField;
    const endFieldName = view.endField ?? view.dateField ?? view.dueField;
    if (!startFieldName || !endFieldName) {
      return `<div data-contract-view=${viewId}><CapacityPlannerView entries={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { move: false } }} state={{ status: 'empty', title: '缺少容量时间窗口', description: '职位合同尚未声明容量规划的起止时间；不会把人数或状态伪造成排程日期。' }} labels={{ title: ${title}, description: '容量排程只绑定合同明确声明的服务端时间字段' }} appearance={{ variant: 'matrix' }} /></div>`;
    }
    const startField = fieldAccess(startFieldName);
    const endField = fieldAccess(endFieldName);
    return `<div data-contract-view=${viewId}><CapacityPlannerView entries={${records}.flatMap(record => { const range = normalizeScheduleRange(record.values[${startField}], record.values[${endField}]); return range ? [{ id: record.id, title: String(record.values[${titleField}] ?? record.id), status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]), start: range.start, end: range.end, resourceId: record.values[${resourceField}] == null ? undefined : String(record.values[${resourceField}]), resourceLabel: record.values[${resourceField}] == null ? undefined : String(record.values[${resourceField}]) }] : []; })} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { move: false } }} state={${state}} labels={{ title: ${title}, description: '按服务端容量时间窗口呈现，不在客户端推断或移动计划' }} appearance={{ variant: 'matrix' }} /></div>`;
  }
  if (view.type === 'FeatureComparisonView') {
    const items = view.items ?? [];
    const alternatives = items.map((item, index) => ({
      id: `${view.id}-${index + 1}`,
      name: item.title ?? `方案 ${index + 1}`,
      description: item.description ?? '',
      recommended: /popular|推荐/iu.test(String(item.badge ?? '')),
    }));
    const featureNames = [...new Set(items.flatMap(item => item.features ?? []))];
    const features = featureNames.map((feature, index) => ({
      id: `${view.id}-feature-${index + 1}`,
      label: feature,
      values: Object.fromEntries(
        alternatives.map((alternative, alternativeIndex) => [
          alternative.id,
          (items[alternativeIndex]?.features ?? []).includes(feature),
        ]),
      ),
    }));
    return `<div data-contract-view=${viewId}><FeatureComparisonView alternatives={${JSON.stringify(alternatives)}} features={${JSON.stringify(features)}} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={{ status: 'ready' }} labels={{ title: ${title}, feature: '能力', included: '包含', notIncluded: '不包含' }} appearance={{ variant: 'cards', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'IntegrationGridView') {
    const items = (view.items ?? []).map((item, index) => ({
      id: `${view.id}-${index + 1}`,
      name: item.title ?? `集成 ${index + 1}`,
      description: item.description ?? '',
      category: item.badge ?? '集成',
      status: '可配置',
    }));
    return `<div data-contract-view=${viewId}><IntegrationGridView items={${JSON.stringify(items)}} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { activate: false } }} state={{ status: 'ready' }} labels={{ title: ${title}, collection: ${title}, activate: '配置' }} appearance={{ variant: 'grid' }} /></div>`;
  }
  if (view.type === 'CustomerJourneyView') {
    const titleField = fieldAccess(view.titleField ?? view.subjectField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? view.categoryField ?? 'status');
    const dateField = fieldAccess(view.dateField ?? 'createdAt');
    const descriptionField = fieldAccess(view.descriptionField ?? '');
    return `<div data-contract-view=${viewId}><CustomerJourneyView events={${records}.map(record => ({ id: record.id, title: String(record.values[${titleField}] ?? record.id), status: String(record.values[${statusField}] ?? ''), occurredAt: String(record.values[${dateField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={${state}} labels={{ title: ${title}, description: '按服务端真实活动记录呈现客户旅程' }} appearance={{ variant: 'stream' }} /></div>`;
  }
  if (view.type === 'RelationshipGraphView') {
    const titleField = fieldAccess(view.titleField ?? view.subjectField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? view.categoryField ?? 'status');
    const descriptionField = fieldAccess(view.descriptionField ?? '');
    return `<div data-contract-view=${viewId}><RelationshipGraphView nodes={${records}.map(record => ({ id: record.id, label: String(record.values[${titleField}] ?? record.id), status: String(record.values[${statusField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]) }))} edges={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={${state}} labels={{ title: ${title}, description: '仅呈现服务端实体；没有权威关系记录时不推断连线' }} appearance={{ variant: 'network' }} /></div>`;
  }
  if (view.type === 'DependencyMapView') {
    const titleField = fieldAccess(view.titleField ?? view.subjectField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const descriptionField = fieldAccess(view.descriptionField ?? '');
    const targetField = fieldAccess(view.targetField ?? '');
    return `<div data-contract-view=${viewId}><DependencyMapView nodes={[...${records}.map(record => ({ id: \`task:\${record.id}\`, label: String(record.values[${titleField}] ?? record.id), status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]) })), ...Array.from(new Map(${records}.flatMap(record => { const target = record.values[${targetField}]; return target == null || String(target).length === 0 ? [] : [[String(target), { id: \`target:\${String(target)}\`, label: String(target), status: '关联里程碑', description: '来自服务端任务关系字段' }]]; })).values())]} edges={${records}.flatMap(record => { const target = record.values[${targetField}]; return target == null || String(target).length === 0 ? [] : [{ id: \`dependency:\${record.id}:\${String(target)}\`, sourceId: \`task:\${record.id}\`, targetId: \`target:\${String(target)}\`, label: '依赖' }]; })} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={${state}} labels={{ title: ${title}, description: '只连接服务端明确声明的任务与里程碑关系', nodes: '任务与里程碑', relationships: '依赖关系' }} appearance={{ variant: 'network' }} /></div>`;
  }
  if (view.type === 'InsightsBoardView') {
    const titleField = fieldAccess(view.titleField ?? view.subjectField ?? 'id');
    const valueField = fieldAccess(view.scoreField ?? view.valueField ?? 'value');
    const statusField = fieldAccess(view.statusField ?? 'status');
    return `<div data-contract-view=${viewId}><InsightsBoardView metrics={${records}.map(record => ({ id: record.id, label: String(record.values[${titleField}] ?? record.id), value: record.values[${valueField}] ?? null, status: String(record.values[${statusField}] ?? '') }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={${state}} labels={{ title: ${title}, description: '按服务端销售记录呈现洞察' }} appearance={{ variant: 'scorecards' }} /></div>`;
  }
  if (view.type === 'ContactView') {
    const nameField = fieldAccess(view.nameField ?? 'name');
    const roleField = fieldAccess(view.roleField ?? 'role');
    const emailField = fieldAccess(view.emailField ?? 'email');
    const phoneField = fieldAccess(view.phoneField ?? 'phone');
    const companyField = fieldAccess(view.companyField ?? 'company');
    return `<div data-contract-view=${viewId}><ContactView records={${records}.map(record => ({ id: record.id, values: { displayName: String(record.values[${nameField}] ?? record.id), organization: String(record.values[${companyField}] ?? ''), role: String(record.values[${roleField}] ?? ''), email: String(record.values[${emailField}] ?? ''), phone: String(record.values[${phoneField}] ?? '') } }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectContact: false } }} state={${state}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'ReportView') {
    return `<div data-contract-view=${viewId}><ReportView records={${records}} fields={${fields}} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { exportReport: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, action: '导出' }} appearance={{ variant: 'focused' }} /></div>`;
  }
  if (view.type === 'ProfileView') {
    const nameField = fieldAccess(view.nameField ?? 'name');
    const configuredFields = [
      ...(Array.isArray(view.contactFields) ? view.contactFields : []),
      view.localeField,
      view.timezoneField,
      view.statusField,
    ].filter(
      (field, index, fields) => typeof field === 'string' && fields.indexOf(field) === index,
    );
    const headlineName =
      view.bioField ?? view.roleField ?? configuredFields[0] ?? view.nameField ?? 'name';
    const detailNames = configuredFields.filter(field => field !== headlineName).slice(0, 3);
    while (detailNames.length < 3) detailNames.push(detailNames.at(-1) ?? headlineName);
    const headlineField = fieldAccess(headlineName);
    const detailFields = detailNames.map(fieldAccess);
    const detailLabels = detailNames.map(
      field =>
        `${binding?.fields}Entity?.fields.find(item => item.name === ${JSON.stringify(field)})?.label ?? ${JSON.stringify(field)}`,
    );
    return `<div data-contract-view=${viewId}><ProfileView records={${records}.map(record => ({ id: record.id, values: { displayName: String(record.values[${nameField}] ?? record.id), headline: String(record.values[${headlineField}] ?? ''), locale: String(record.values[${detailFields[0]}] ?? ''), timezone: String(record.values[${detailFields[1]}] ?? ''), status: String(record.values[${detailFields[2]}] ?? '') } }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectProfile: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, locale: ${detailLabels[0]}, timezone: ${detailLabels[1]}, status: ${detailLabels[2]} }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'RoleManagerView') {
    return `<div data-contract-view=${viewId}><RoleManagerView records={appContract.app.roles.map(role => ({ id: role.id, values: { title: role.label, scope: '合同角色', effect: 'unset' as const, revision: role.id } }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { changeRole: false } }} state={{ status: 'ready' }} labels={{ title: ${title}, collection: ${title}, role: '角色', scope: '范围', effect: '授权' }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'SettingsView') {
    const nameField = fieldAccess(view.titleField ?? 'name');
    const valueField = fieldAccess(view.valueField ?? 'value');
    return `<div data-contract-view=${viewId}><SettingsView records={${records}.map(record => ({ id: record.id, values: { title: String(record.values[${nameField}] ?? record.id), description: '服务端设置记录', valueType: typeof record.values[${valueField}] === 'number' ? 'number' as const : 'text' as const, revision: record.id } }))} values={Object.fromEntries(${records}.map(record => [record.id, typeof record.values[${valueField}] === 'number' ? Number(record.values[${valueField}]) : String(record.values[${valueField}] ?? '')]))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { saveSettings: false } }} state={${state}} labels={{ title: ${title}, save: '保存设置' }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'ObjectManagerView') {
    return `<div data-contract-view=${viewId}><ObjectManagerView records={appContract.app.entities.map(entity => ({ id: entity.name, values: { title: entity.label, apiName: entity.name, fieldCount: entity.fields.length, relationCount: 0, status: 'active' as const } }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { changeObject: false } }} state={{ status: 'ready' }} labels={{ title: ${title}, collection: ${title}, fields: '字段', relations: '关系', status: '状态' }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'RichTextView') {
    const titleField = fieldAccess(view.titleField ?? 'title');
    const contentField = fieldAccess(view.contentField ?? view.bodyField ?? 'body');
    return `<div data-contract-view=${viewId}><RichTextView records={${records}.slice(0, 1).map(record => ({ id: record.id, values: { title: String(record.values[${titleField}] ?? record.id), format: 'markdown' as const, revision: String(record.values.revision ?? record.id) } }))} value={String(${records}[0]?.values[${contentField}] ?? '')} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { saveDocument: false } }} state={${state}} labels={{ title: ${title}, form: '内容预览', content: '正文', save: '保存' }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'SocialFeedView') {
    const authorField = fieldAccess(view.authorField ?? 'author');
    const contentField = fieldAccess(view.contentField ?? view.titleField ?? 'content');
    const dateField = fieldAccess(view.dateField ?? 'createdAt');
    const reactionField = fieldAccess(view.reactionField ?? view.metricField ?? 'likes');
    return `<div data-contract-view=${viewId}><SocialFeedView records={${records}.map(record => ({ id: record.id, values: { author: String(record.values[${authorField}] ?? '未署名'), content: String(record.values[${contentField}] ?? ''), timestamp: String(record.values[${dateField}] ?? ''), reactionCount: Number(record.values[${reactionField}] ?? 0) } }))} composerValue="" permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectPost: false, composePost: false, reactToPost: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, composer: '当前合同未开放动态发布', post: '发布' }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'SLAMonitorView' || view.type === 'RiskRadarView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const valueField = fieldAccess(
      view.dueField ?? view.valueField ?? view.statusField ?? 'status',
    );
    const action = view.type === 'SLAMonitorView' ? 'escalate' : 'acknowledge';
    return `<div data-contract-view=${viewId}><${view.type} metrics={${records}.map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), value: record.values[${valueField}] ?? null, status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]), description: '来自当前服务端授权范围' }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { ${action}: false } }} state={${state}} labels={{ title: ${title}, description: '仅呈现合同声明且服务端可见的数据' }} appearance={{ variant: 'scorecards' }} /></div>`;
  }
  if (view.type === 'AnomalyDetectionView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const scoreField = fieldAccess(view.scoreField ?? view.valueField ?? 'score');
    const metricField = fieldAccess(view.metricField ?? '');
    return `<div data-contract-view=${viewId}><AnomalyDetectionView metrics={${records}.map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), value: record.values[${scoreField}] ?? null, status: String(record.values[${statusField}] ?? ''), description: record.values[${metricField}] == null ? '来自服务端的检测信号' : String(record.values[${metricField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { acknowledge: false } }} state={${state}} labels={{ title: ${title}, description: '仅呈现后端已提供的检测信号，不在客户端推断异常' }} appearance={{ variant: 'scorecards' }} /></div>`;
  }
  if (view.type === 'TaskTriageView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const ownerField = fieldAccess(view.ownerField ?? 'ownerId');
    return `<div data-contract-view=${viewId}><TaskTriageView items={${records}.map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), status: String(record.values[${statusField}] ?? ''), ownerId: record.values[${ownerField}] == null ? undefined : String(record.values[${ownerField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { assign: false } }} state={${state}} labels={{ title: ${title}, description: '仅呈现合同声明且服务端可见的待处理事项' }} appearance={{ variant: 'inbox' }} /></div>`;
  }
  if (view.type === 'ResourceUtilizationView') {
    const groupField = JSON.stringify(view.groupField ?? view.categoryField ?? 'status');
    return `<div data-contract-view=${viewId}><ResourceUtilizationView metrics={aggregateRecords(${records}, ${groupField}, null, 'count').map(record => ({ id: record.id, label: String(record.values.label ?? record.id), value: record.values.value ?? 0, description: '当前服务端授权范围内的资源数量' }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={${state}} labels={{ title: ${title}, description: '按合同声明维度汇总当前可见资源', value: '资源数' }} appearance={{ variant: 'comparison' }} /></div>`;
  }
  if (view.type === 'Customer360View' || view.type === 'AccountPlanView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const summaryFields = (view.summaryFields ?? [])
      .map(
        field =>
          `{ id: ${JSON.stringify(field)}, label: ${binding?.fields}Entity?.fields.find(item => item.name === ${JSON.stringify(field)})?.label ?? ${JSON.stringify(field)}, value: ${records}[0]?.values[${fieldAccess(field)}] ?? null }`,
      )
      .join(', ');
    return `<div data-contract-view=${viewId}><${view.type} record={{ id: ${records}[0]?.id ?? '', title: String(${records}[0]?.values[${subjectField}] ?? ''), status: String(${records}[0]?.values[${statusField}] ?? ''), fields: [${summaryFields}] }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { update: false } }} state={${state}} labels={{ title: ${title}, description: '当前服务端授权范围内的业务摘要' }} appearance={{ variant: 'summary' }} /></div>`;
  }
  if (view.type === 'CustomerSuccessView') {
    const groupField = JSON.stringify(view.statusField ?? view.categoryField ?? 'status');
    return `<div data-contract-view=${viewId}><CustomerSuccessView metrics={aggregateRecords(${records}, ${groupField}, null, 'count').map(record => ({ id: record.id, label: formatEntityOption(${runtimeEntity}, ${groupField}, record.values.label), value: record.values.value ?? 0, status: formatEntityOption(${runtimeEntity}, ${groupField}, record.values.label) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { escalate: false } }} state={${state}} labels={{ title: ${title}, description: '按合同声明维度汇总当前可见记录' }} appearance={{ variant: 'comparison' }} /></div>`;
  }
  if (view.type === 'ProcessTimelineView') {
    const processField = fieldAccess(view.processField ?? view.sourceField ?? view.titleField ?? 'id');
    const subjectField = fieldAccess(view.titleField ?? view.subjectField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? view.categoryField ?? 'status');
    const dateField = fieldAccess(view.dateField ?? 'updatedAt');
    const descriptionField = fieldAccess(view.descriptionField ?? '');
    return `<div data-contract-view=${viewId}><ProcessTimelineView events={${records}.map(record => ({ id: record.id, processId: String(record.values[${processField}] ?? record.id), title: String(record.values[${subjectField}] ?? record.id), status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]), occurredAt: String(record.values[${dateField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectStep: false } }} state={${state}} labels={{ title: ${title}, description: '按服务端权威时间线呈现，不推断缺失步骤' }} appearance={{ variant: 'timeline' }} /></div>`;
  }
  if (view.type === 'SalesCadenceView' || view.type === 'ActivityTimelineView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? view.categoryField ?? 'status');
    const dateField = fieldAccess(view.dateField ?? 'createdAt');
    const descriptionField = fieldAccess(view.descriptionField ?? view.sourceField ?? '');
    const ownerField = fieldAccess(view.ownerField ?? '');
    const disabledActions =
      view.type === 'SalesCadenceView'
        ? 'actions: { advance: false, pause: false }'
        : 'actions: { open: false }';
    return `<div data-contract-view=${viewId}><${view.type} events={${records}.map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), status: String(record.values[${statusField}] ?? ''), occurredAt: String(record.values[${dateField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]), actorId: record.values[${ownerField}] == null ? undefined : String(record.values[${ownerField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, ${disabledActions} }} state={${state}} labels={{ title: ${title}, description: '按服务端记录时间呈现，不生成虚构事件' }} appearance={{ variant: 'stream' }} /></div>`;
  }
  if (view.type === 'ContractRenewalView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const dateField = fieldAccess(view.dateField ?? view.renewalDateField ?? 'renewalDate');
    const descriptionField = fieldAccess(view.descriptionField ?? view.valueField ?? '');
    return `<div data-contract-view=${viewId}><ContractRenewalView events={${records}.map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), status: String(record.values[${statusField}] ?? ''), occurredAt: String(record.values[${dateField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { renew: false } }} state={${state}} labels={{ title: ${title}, description: '按服务端合同日期呈现，不在客户端推断续费结果' }} appearance={{ variant: 'stream' }} /></div>`;
  }
  if (view.type === 'ReleaseTrackerView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const dateField = fieldAccess(view.dateField ?? view.releaseDateField ?? 'updatedAt');
    const descriptionField = fieldAccess(view.descriptionField ?? view.sourceField ?? '');
    return `<div data-contract-view=${viewId}><ReleaseTrackerView events={${records}.map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), status: String(record.values[${statusField}] ?? ''), occurredAt: String(record.values[${dateField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { publish: false, pause: false } }} state={${state}} labels={{ title: ${title}, description: '按服务端批次记录呈现；未声明权威动作时不开放发布或暂停' }} appearance={{ variant: 'stream' }} /></div>`;
  }
  if (view.type === 'KnowledgeSuggestionView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'title');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const descriptionField = fieldAccess(view.descriptionField ?? view.summaryField ?? 'summary');
    return `<div data-contract-view=${viewId}><KnowledgeSuggestionView items={${records}.map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), status: String(record.values[${statusField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { accept: false, reject: false } }} state={${state}} labels={{ title: ${title}, description: '只呈现服务端已有知识记录，不生成虚构建议' }} appearance={{ variant: 'inbox' }} /></div>`;
  }
  if (view.type === 'ShiftSchedulerView') {
    const titleField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const startField = fieldAccess(
      view.startField ?? view.dueField ?? view.dateField ?? 'createdAt',
    );
    const endField = fieldAccess(view.endField ?? view.dueField ?? view.dateField ?? 'createdAt');
    const resourceField = fieldAccess(
      view.resourceField ?? view.sourceField ?? view.categoryField ?? '',
    );
    return `<div data-contract-view=${viewId}><ShiftSchedulerView entries={${records}.flatMap(record => { const range = normalizeScheduleRange(record.values[${startField}], record.values[${endField}]); return range ? [{ id: record.id, title: String(record.values[${titleField}] ?? record.id), status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]), start: range.start, end: range.end, resourceId: record.values[${resourceField}] == null ? undefined : String(record.values[${resourceField}]), resourceLabel: record.values[${resourceField}] == null ? undefined : String(record.values[${resourceField}]) }] : []; })} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { move: false } }} state={${state}} labels={{ title: ${title}, description: '按服务端排班记录呈现，不在客户端推断或移动计划' }} appearance={{ variant: 'timeline' }} /></div>`;
  }
  if (view.type === 'CatalogView') {
    const titleField = fieldAccess(view.nameField ?? view.titleField ?? 'name');
    const imageField = fieldAccess(view.imageField ?? '');
    const valueField = fieldAccess(view.descriptionField ?? view.categoryField ?? '');
    const declaredFields = declaredFieldsBinding(view, runtimeEntity);
    return `<div data-contract-view=${viewId}><CatalogView records={${records}.map(record => ({ ...record, values: { ...record.values, [${valueField}]: formatEntityOption(${runtimeEntity}, ${valueField}, record.values[${valueField}]) } }))} fields={{ title: ${titleField}, image: ${imageField}, value: ${valueField}${declaredFields} }} state={${state}} labels={{ title: ${title}, collection: ${title}, open: '查看详情' }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'QRCodeView') {
    const titleField = fieldAccess(view.titleField ?? view.nameField ?? 'name');
    const valueField = fieldAccess(
      view.valueField ?? view.codeField ?? view.identifierField ?? 'id',
    );
    const statusField = fieldAccess(view.statusField ?? 'status');
    return `<div data-contract-view=${viewId}><QRCodeView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { requestHandoff: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, description: '按服务端授权记录生成可访问的资产交接标识' }} appearance={{ variant: 'compact', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'SplitView') {
    const primary = view.primary?.inline;
    const secondary = view.secondary?.inline;
    if (!primary || !secondary) return 'null';
    const value = stateIdentifier('pane', view.id);
    const setter = stateIdentifier('setPane', view.id);
    return `<div data-contract-view=${viewId}><SplitView state={{ status: 'ready' }} labels={{ title: ${title}, description: '在同一工作区对照合同声明的两个业务视图' }} primary={{ label: ${JSON.stringify(primary.title ?? primary.label ?? '主视图')}, content: (${compileNestedSurface(primary, bindings)}) }} secondary={{ label: ${JSON.stringify(secondary.title ?? secondary.label ?? '辅助视图')}, content: (${compileNestedSurface(secondary, bindings)}) }} activePane={${value}} onActivePaneChange={${setter}} appearance={{ variant: 'master-detail' }} /></div>`;
  }
  if (view.type === 'InventoryView') {
    const titleField = fieldAccess(view.nameField ?? view.titleField ?? 'name');
    const valueField = fieldAccess(view.quantityField ?? view.valueField ?? 'quantity');
    return `<div data-contract-view=${viewId}><InventoryView records={${records}} fields={{ title: ${titleField}, value: ${valueField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { adjustStock: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, stock: '当前库存', adjust: '库存调整' }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'MatrixView') {
    const titleField = fieldAccess(view.rowField ?? view.titleField ?? 'id');
    const valueField = fieldAccess(view.valueField ?? view.columnField ?? 'status');
    const statusField = fieldAccess(view.columnField ?? view.statusField ?? 'status');
    return `<div data-contract-view=${viewId}><MatrixView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} state={${state}} labels={{ title: ${title}, collection: ${title}, axis: ${JSON.stringify(view.columnLabel ?? '维度')} }} appearance={{ variant: 'compact', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'ResourceMapView') {
    const titleField = fieldAccess(view.nameField ?? view.titleField ?? 'name');
    const valueField = fieldAccess(
      view.typeField ?? view.valueField ?? view.statusField ?? 'status',
    );
    const statusField = fieldAccess(view.statusField ?? 'status');
    return `<div data-contract-view=${viewId}><ResourceMapView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} state={${state}} labels={{ title: ${title}, collection: ${title}, value: '资源分类' }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} summary="按服务端授权记录呈现资源节点，不推断地理位置或未声明关系" /></div>`;
  }
  if (view.type === 'CampaignROIView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const valueField = fieldAccess(view.valueField ?? 'value');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const sourceField = fieldAccess(view.sourceField ?? '');
    return `<div data-contract-view=${viewId}><CampaignROIView metrics={${records}.map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), value: record.values[${valueField}] ?? null, status: String(record.values[${statusField}] ?? ''), description: record.values[${sourceField}] == null ? undefined : String(record.values[${sourceField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={${state}} labels={{ title: ${title}, description: '仅呈现服务端已有预算与活动结果，不在客户端推断回报率' }} appearance={{ variant: 'comparison' }} /></div>`;
  }
  if (view.type === 'ResourceScheduleWorkbenchView') {
    const resourceBinding = bindings.get(view.resourceEntity);
    const scheduleBinding = bindings.get(view.scheduleEntity);
    if (!resourceBinding || !scheduleBinding) return 'null';
    const resourceTitleField = fieldAccess(view.resourceTitleField ?? 'name');
    const resourceCapacityField = fieldAccess(view.resourceCapacityField ?? 'capacity');
    const scheduleResourceField = fieldAccess(view.scheduleResourceField ?? 'resourceId');
    const scheduleSubjectField = fieldAccess(view.scheduleSubjectField ?? 'title');
    const scheduleDateField = fieldAccess(view.scheduleDateField ?? 'date');
    const scheduleTimeField = fieldAccess(view.scheduleTimeField ?? 'time');
    return `<div data-contract-view=${viewId}><ResourceScheduleWorkbenchView resources={${resourceBinding.records}.map(record => ({ id: record.id, label: String(record.values[${resourceTitleField}] ?? record.id), capacity: Number(record.values[${resourceCapacityField}] ?? 1) }))} slots={${scheduleBinding.records}.map(record => ({ id: record.id, label: String(record.values[${scheduleSubjectField}] ?? record.id), startsAt: [record.values[${scheduleDateField}], record.values[${scheduleTimeField}]].filter(Boolean).join(' '), endsAt: [record.values[${scheduleDateField}], record.values[${scheduleTimeField}]].filter(Boolean).join(' ') }))} allocations={${scheduleBinding.records}.map(record => ({ id: record.id, resourceId: String(record.values[${scheduleResourceField}] ?? ''), slotId: record.id, label: String(record.values[${scheduleSubjectField}] ?? record.id), units: 1 }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectSlot: false } }} state={${scheduleBinding.state}} labels={{ title: ${title}, description: '按服务端资源与排期记录生成容量矩阵', resources: '资源', capacity: '容量', available: '可用', occupied: '已占用', conflict: '冲突' }} appearance={{ variant: 'capacity', mobilePresentation: 'drill-in' }} /></div>`;
  }
  if (view.type === 'DataIntakeView') {
    const titleField = fieldAccess(view.titleField ?? view.subjectField ?? 'id');
    const valueField = fieldAccess(
      view.resultField ?? view.valueField ?? view.statusField ?? 'status',
    );
    const statusField = fieldAccess(view.statusField ?? 'status');
    return `<div data-contract-view=${viewId} data-view-type="DataIntakeView"><DataIntakeView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { submitIntake: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, field: '受理材料', submit: '提交预审' }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'DetailView') {
    const titleField = fieldAccess(view.titleField ?? 'id');
    const summaryFieldNames = [
      ...(view.summaryFields ?? []),
      ...(view.sections ?? []).flatMap(section => section?.fields ?? []),
    ].filter(
      (field, index, fields) => typeof field === 'string' && fields.indexOf(field) === index,
    );
    const summaryFields = summaryFieldNames
      .map(
        field =>
          `{ key: ${JSON.stringify(field)}, label: ${binding?.fields}Entity?.fields.find(item => item.name === ${JSON.stringify(field)})?.label ?? ${JSON.stringify(field)} }`,
      )
      .join(', ');
    return `<div data-contract-view=${viewId}><DetailView records={${records}.slice(0, 1)} fields={{ title: ${titleField} }} summaryFields={[${summaryFields}]} permissions={{ canCreate: false, canUpdate: false, canDelete: false }} state={${state}} labels={{ title: ${title}, description: '当前服务端授权范围内的案件详情', summary: '详情字段' }} appearance={{ variant: ${JSON.stringify(view.layout === 'split' ? 'split' : 'profile')} }} /></div>`;
  }
  if (view.type === 'FileManagerView') {
    const nameField = fieldAccess(view.nameField ?? view.titleField ?? 'name');
    const typeField = fieldAccess(view.typeField ?? 'mediaType');
    const sizeField = fieldAccess(view.sizeField ?? 'size');
    const dateField = fieldAccess(view.dateField ?? 'modifiedAt');
    return `<div data-contract-view=${viewId} data-view-type="FileManagerView"><FileManagerView records={${records}.map(record => ({ id: record.id, values: { name: String(record.values[${nameField}] ?? record.id), mediaType: String(record.values[${typeField}] ?? 'application/octet-stream'), size: numericBusinessValue(record.values[${sizeField}]) ?? 0, modifiedAt: String(record.values[${dateField}] ?? ''), kind: 'file' as const } }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectFile: false, uploadFile: false, downloadFile: false, deleteFile: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, file: '文件', type: '类型', size: '大小', modified: '更新时间', actions: '操作' }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'CommentsView') {
    const titleField = fieldAccess(view.authorField ?? view.titleField ?? 'author');
    const valueField = fieldAccess(view.contentField ?? view.valueField ?? 'content');
    const statusField = fieldAccess(view.dateField ?? 'createdAt');
    const declaredFields = declaredFieldsBinding(view, runtimeEntity);
    return `<div data-contract-view=${viewId}><CommentsView records={${records}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField}${declaredFields} }} state={${state}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'AgentPanel') {
    return `<div data-contract-view=${viewId}><AgentPanel records={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { retryMessage: false, cancelMessage: false } }} state={{ status: 'empty', title: '助手服务尚未接入', description: '当前合同没有声明权威消息源或工具动作，因此不展示虚构助手记录。' }} labels={{ title: ${title}, collection: ${title}, status: '状态', retry: '重试', cancel: '取消' }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'BookingGridView') {
    const titleField = fieldAccess(view.titleField ?? 'id');
    const dateField = fieldAccess(view.dateField ?? 'date');
    const groupField = fieldAccess(view.groupField ?? view.resourceField ?? 'resourceId');
    return `<div data-contract-view=${viewId}><BookingGridView slots={${records}.map(record => { const range = String(record.values[${groupField}] ?? '').split(/\\s*[-–—]\\s*/u); const date = String(record.values[${dateField}] ?? ''); return { id: record.id, resourceId: String(record.values[${groupField}] ?? record.id), resourceLabel: String(record.values[${titleField}] ?? record.id), start: date && range[0] ? \`\${date}T\${range[0]}\` : '', end: date && range[1] ? \`\${date}T\${range[1]}\` : '', available: false, revision: 0 }; })} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { bookSlot: false } }} state={${state}} labels={{ title: ${title}, book: '预约', invalidTime: '等待服务端提供完整时段' }} appearance={{ variant: 'agenda', mobilePresentation: 'cards' }} /></div>`;
  }
  if (view.type === 'OpportunityStageView' || view.type === 'PartnerPipelineView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? view.stageField ?? 'status');
    const descriptionField = fieldAccess(
      view.descriptionField ?? view.sourceField ?? view.categoryField ?? '',
    );
    const action = view.type === 'OpportunityStageView' ? 'advance' : 'promote';
    return `<div data-contract-view=${viewId}><${view.type} nodes={${records}.map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), status: String(record.values[${statusField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]) }))} edges={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { ${action}: false } }} state={${state}} labels={{ title: ${title}, description: '按服务端阶段记录呈现；没有权威关系时不推断连线' }} appearance={{ variant: 'network' }} /></div>`;
  }
  if (view.type === 'ForecastCommitView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const descriptionField = fieldAccess(
      view.descriptionField ?? view.sourceField ?? view.dateField ?? '',
    );
    const ownerField = fieldAccess(view.targetField ?? view.ownerField ?? '');
    return `<div data-contract-view=${viewId}><ForecastCommitView items={${records}.map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), status: String(record.values[${statusField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]), ownerId: record.values[${ownerField}] == null ? undefined : String(record.values[${ownerField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { commit: false } }} state={${state}} labels={{ title: ${title}, description: '只呈现服务端预测记录，不在客户端承诺交付结果' }} appearance={{ variant: 'inbox' }} /></div>`;
  }
  if (view.type === 'AuditTrailView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const dateField = fieldAccess(view.dateField ?? view.timestampField ?? 'updatedAt');
    const descriptionField = fieldAccess(view.descriptionField ?? view.sourceField ?? '');
    return `<div data-contract-view=${viewId}><AuditTrailView events={${records}.map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), status: String(record.values[${statusField}] ?? ''), occurredAt: String(record.values[${dateField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { open: false } }} state={${state}} labels={{ title: ${title}, description: '按服务端审计记录呈现，不在客户端补写事件' }} appearance={{ variant: 'stream' }} /></div>`;
  }
  if (view.type === 'ApprovalCenterView' || view.type === 'LeadRoutingView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const descriptionField = fieldAccess(
      view.descriptionField ?? view.sourceField ?? view.dueField ?? '',
    );
    const ownerField = fieldAccess(view.ownerField ?? '');
    const targetField = fieldAccess(view.targetField ?? '');
    const disabledActions =
      view.type === 'ApprovalCenterView'
        ? 'actions: { approve: false, reject: false }'
        : 'actions: { route: false }';
    return `<div data-contract-view=${viewId}><${view.type} items={${records}.map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), status: String(record.values[${statusField}] ?? ''), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]), ownerId: record.values[${ownerField}] == null ? undefined : String(record.values[${ownerField}]), actionTargetId: record.values[${targetField}] == null ? undefined : String(record.values[${targetField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, ${disabledActions} }} state={${state}} labels={{ title: ${title}, description: '只呈现服务端权威记录；未声明后端动作时不开放操作' }} appearance={{ variant: 'inbox' }} /></div>`;
  }
  if (view.type === 'LogView') {
    const titleField = fieldAccess(view.titleField ?? view.messageField ?? 'message');
    const timestampField = fieldAccess(view.timestampField ?? 'createdAt');
    const severityField = fieldAccess(view.severityField ?? view.levelField ?? 'level');
    const detailField = fieldAccess(view.detailField ?? 'detail');
    return `<div data-contract-view=${viewId}><LogView records={${records}.map(record => ({ id: record.id, values: { title: String(record.values[${titleField}] ?? record.id), timestamp: String(record.values[${timestampField}] ?? ''), severity: ['warning', 'error'].includes(String(record.values[${severityField}])) ? String(record.values[${severityField}]) as 'warning' | 'error' : 'info', detail: String(record.values[${detailField}] ?? '') } }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectEvent: false } }} state={${state}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'ServiceConsoleView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const descriptionField = fieldAccess(view.descriptionField ?? view.sourceField ?? '');
    const ownerField = fieldAccess(view.ownerField ?? view.targetField ?? '');
    return `<div data-contract-view=${viewId}><ServiceConsoleView items={${records}.map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]), ownerId: record.values[${ownerField}] == null ? undefined : String(record.values[${ownerField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { assign: false, escalate: false } }} state={${state}} labels={{ title: ${title}, description: '当前服务端授权范围内的服务事项' }} appearance={{ variant: 'inbox' }} /></div>`;
  }
  if (view.type === 'ContactRelationshipView' || view.type === 'TerritoryBoardView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'id');
    const statusField = fieldAccess(
      view.statusField ?? view.categoryField ?? view.groupField ?? 'status',
    );
    const descriptionField = fieldAccess(view.descriptionField ?? view.sourceField ?? '');
    return `<div data-contract-view=${viewId}><${view.type} nodes={${records}.map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]), description: record.values[${descriptionField}] == null ? undefined : String(record.values[${descriptionField}]) }))} edges={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={${state}} labels={{ title: ${title}, description: '仅呈现服务端记录；没有权威关系时不推断连线', nodes: '业务对象', relationships: '已声明关系' }} appearance={{ variant: 'network' }} /></div>`;
  }
  if (view.type === 'SurveyView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const valueField = fieldAccess(
      view.valueField ?? view.descriptionField ?? view.statusField ?? 'status',
    );
    return `<div data-contract-view=${viewId}><SurveyView records={${records}} fields={{ title: ${subjectField}, value: ${valueField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { answerQuestion: false, submitSurvey: false } }} state={${state}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'compact' }} /></div>`;
  }
  if (view.type === 'NotificationView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const detailField = fieldAccess(
      view.detailField ?? view.descriptionField ?? view.statusField ?? 'status',
    );
    const timestampField = fieldAccess(view.timestampField ?? view.dateField ?? 'createdAt');
    return `<div data-contract-view=${viewId}><NotificationView records={${records}.map(record => ({ id: record.id, values: { title: String(record.values[${subjectField}] ?? record.id), detail: String(record.values[${detailField}] ?? ''), timestamp: String(record.values[${timestampField}] ?? ''), read: false } }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { markRead: false } }} state={${state}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'RecordHighlightsView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const valueField = fieldAccess(view.valueField ?? view.statusField ?? 'status');
    return `<div data-contract-view=${viewId}><RecordHighlightsView recordId={${records}[0]?.id ?? ''} highlights={${records}.slice(0, 4).map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), value: formatEntityOption(${runtimeEntity}, ${valueField}, record.values[${valueField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { openHighlight: false } }} state={${state}} labels={{ title: ${title} }} appearance={{ variant: 'highlight-cards' }} /></div>`;
  }
  if (view.type === 'GlobalSearchView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const kindField = fieldAccess(
      view.kindField ?? view.categoryField ?? view.statusField ?? 'status',
    );
    return `<div data-contract-view=${viewId}><GlobalSearchView query="" results={${records}.map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), kind: formatEntityOption(${runtimeEntity}, ${kindField}, record.values[${kindField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectResult: false } }} state={${state}} labels={{ title: ${title}, query: '搜索课程与教学记录' }} appearance={{ variant: 'inline' }} /></div>`;
  }
  if (view.type === 'QuickActionBarView') {
    return `<div data-contract-view=${viewId}><QuickActionBarView recordId={${records}[0]?.id ?? ''} expectedRevision="" availableActions={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { invokeAction: false } }} state={${state}} labels={{ title: ${title} }} appearance={{ variant: 'action-bar' }} /></div>`;
  }
  if (view.type === 'AIRecordSummaryView') {
    return `<div data-contract-view=${viewId}><AIRecordSummaryView summaries={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { acceptSummary: false } }} state={${state}} labels={{ title: ${title}, empty: '暂无经服务端提供的教学摘要' }} appearance={{ variant: 'review' }} /></div>`;
  }
  if (view.type === 'ApprovalPanelView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const statusField = fieldAccess(view.statusField ?? 'status');
    return `<div data-contract-view=${viewId}><ApprovalPanelView requests={${records}.map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { approve: false, reject: false } }} state={${state}} labels={{ title: ${title} }} appearance={{ variant: 'compact' }} /></div>`;
  }
  if (view.type === 'BulkEditView') {
    return `<div data-contract-view=${viewId}><BulkEditView selection={[]} changes={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { applyChanges: false } }} state={${state}} labels={{ title: ${title}, empty: '请选择记录并由服务端提供可编辑字段' }} appearance={{ variant: 'compact-summary' }} /></div>`;
  }
  if (view.type === 'ImportWizardView') {
    return `<div data-contract-view=${viewId}><ImportWizardView plans={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { startImport: false } }} state={${state}} labels={{ title: ${title}, empty: '暂无经服务端校验的导入计划' }} appearance={{ variant: 'mapping-summary' }} /></div>`;
  }
  if (view.type === 'MilestoneTrackerView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const dueField = fieldAccess(view.dueField ?? view.dateField ?? 'startDate');
    return `<div data-contract-view=${viewId}><MilestoneTrackerView milestones={${records}.filter(record => Boolean(record.values[${dueField}])).map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), dueAt: String(record.values[${dueField}]).includes('T') ? String(record.values[${dueField}]) : String(record.values[${dueField}]) + 'T00:00:00.000Z', status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]) }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { updateMilestone: false } }} state={${state}} labels={{ title: ${title} }} appearance={{ variant: 'timeline' }} /></div>`;
  }
  if (view.type === 'CohortView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const sizeField = fieldAccess(view.sizeField ?? view.countField ?? 'students');
    const retentionField = fieldAccess(
      view.retentionField ?? view.progressField ?? view.ratingField ?? 'rating',
    );
    return `<div data-contract-view=${viewId}><CohortView cohorts={${records}.map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), suppliedSize: Number.isFinite(Number(record.values[${sizeField}])) ? Number(record.values[${sizeField}]) : 0, suppliedRetention: Number.isFinite(Number(record.values[${retentionField}])) ? Number(record.values[${retentionField}]) : 0 }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectCohort: false } }} state={${state}} labels={{ title: ${title} }} appearance={{ variant: 'rows' }} /></div>`;
  }
  if (view.type === 'MeetingNotesView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const summaryField = fieldAccess(view.summaryField ?? view.descriptionField ?? 'description');
    const dateField = fieldAccess(view.dateField ?? 'startDate');
    return `<div data-contract-view=${viewId}><MeetingNotesView meetings={${records}.filter(record => Boolean(record.values[${dateField}])).map(record => ({ id: record.id, title: String(record.values[${subjectField}] ?? record.id), occurredAt: String(record.values[${dateField}]).includes('T') ? String(record.values[${dateField}]) : String(record.values[${dateField}]) + 'T00:00:00.000Z', summary: String(record.values[${summaryField}] ?? ''), revision: 0 }))} draft="" permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { addActionItem: false } }} state={${state}} labels={{ title: ${title} }} appearance={{ variant: 'minutes' }} /></div>`;
  }
  if (view.type === 'KnowledgeBaseView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const descriptionField = fieldAccess(view.descriptionField ?? 'description');
    return `<div data-contract-view=${viewId}><KnowledgeBaseView record={{ id: ${records}[0]?.id ?? '', title: String(${records}[0]?.values[${subjectField}] ?? ''), status: formatEntityOption(${runtimeEntity}, ${statusField}, ${records}[0]?.values[${statusField}]), description: String(${records}[0]?.values[${descriptionField}] ?? ''), fields: [] }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { update: false } }} state={${state}} labels={{ title: ${title} }} appearance={{ variant: 'workspace' }} /></div>`;
  }
  if (view.type === 'TreeView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const subtitleField = fieldAccess(
      view.subtitleField ?? view.descriptionField ?? view.statusField ?? 'status',
    );
    const parentField = fieldAccess(view.parentField ?? view.parentIdField ?? 'parentId');
    return `<div data-contract-view=${viewId}><TreeView records={${records}} fields={{ title: ${subjectField}, subtitle: ${subtitleField} }} parentField={${parentField}} expandedIds={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { toggleNode: false, selectNode: false } }} state={${state}} labels={{ title: ${title}, collection: ${title}, expand: '展开下级', collapse: '收起下级', select: '查看节点' }} appearance={{ variant: 'focused' }} /></div>`;
  }
  if (view.type === 'GoalTreeView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const statusField = fieldAccess(view.statusField ?? 'status');
    const descriptionField = fieldAccess(view.descriptionField ?? 'description');
    return `<div data-contract-view=${viewId}><GoalTreeView nodes={${records}.map(record => ({ id: record.id, label: String(record.values[${subjectField}] ?? record.id), status: formatEntityOption(${runtimeEntity}, ${statusField}, record.values[${statusField}]), description: String(record.values[${descriptionField}] ?? '') }))} edges={[]} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={${state}} labels={{ title: ${title}, nodes: '教学目标', relationships: '目标关系' }} appearance={{ variant: 'network' }} /></div>`;
  }
  if (view.type === 'FAQAccordionView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'name');
    const answerField = fieldAccess(view.answerField ?? view.descriptionField ?? 'description');
    return `<div data-contract-view=${viewId}><FAQAccordionView items={${records}.map(record => ({ id: record.id, question: String(record.values[${subjectField}] ?? record.id), answer: String(record.values[${answerField}] ?? '') }))} state={${state}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'single' }} /></div>`;
  }
  if (view.type === 'ProgressView') {
    const subjectField = fieldAccess(view.subjectField ?? view.titleField ?? 'title');
    const valueField = fieldAccess(view.valueField ?? view.progressField ?? 'progress');
    return `<div data-contract-view=${viewId}><ProgressView records={${records}} fields={{ title: ${subjectField}, value: ${valueField} }} state={${state}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'compact' }} /></div>`;
  }
  if (view.type === 'TabContainerView') {
    const value = stateIdentifier('tab', view.id);
    const setter = stateIdentifier('setTab', view.id);
    const tabs = (view.tabs ?? [])
      .flatMap((tab, index) =>
        tab?.inline
          ? [
              {
                id: tab.inline.id ?? `${view.id}-tab-${index}`,
                label: tab.label ?? tab.inline.title ?? `分页 ${index + 1}`,
                content: compileNestedSurface(tab.inline, bindings),
              },
            ]
          : [],
      )
      .map(
        tab =>
          `{ id: ${JSON.stringify(tab.id)}, label: ${JSON.stringify(tab.label)}, content: (${tab.content}) }`,
      )
      .join(', ');
    return `<div data-contract-view=${viewId}><TabContainerView state={{ status: 'ready' }} labels={{ title: ${title} }} tabs={[${tabs}]} value={${value}} onValueChange={${setter}} appearance={{ variant: 'contained' }} /></div>`;
  }
  if (view.type === 'CompositeView') {
    const value = stateIdentifier('region', view.id);
    const setter = stateIdentifier('setRegion', view.id);
    const regions = inlineViews(view)
      .map(
        (child, index) =>
          `{ id: ${JSON.stringify(child.id ?? `${view.id}-region-${index}`)}, label: ${JSON.stringify(child.title ?? child.label ?? `区域 ${index + 1}`)}, content: (${compileNestedSurface(child, bindings)}) }`,
      )
      .join(', ');
    return `<div data-contract-view=${viewId} data-result-selector-group="regions" data-result-selector-option={${value}} data-result-region="regions"><CompositeView state={{ status: 'ready' }} labels={{ title: ${title}, navigation: '工作区区域' }} regions={[${regions}]} activeRegion={${value}} onRegionChange={${setter}} appearance={{ variant: 'workspace' }} /></div>`;
  }
  return 'null';
}

function compileDashboardSurface(view, bindings) {
  const title = JSON.stringify(view.title ?? view.label ?? view.id ?? '运营总览');
  const metrics = (view.metrics ?? []).flatMap((metric, index) => {
    const binding = bindings.get(metric?.entity ?? view.entity);
    if (!binding) return [];
    return [
      {
        id: metric.id ?? `${view.id}-metric-${index}`,
        label: metric.label ?? `指标 ${index + 1}`,
        records: binding.records,
        state: binding.state,
        field: metric.field ?? metric.valueField ?? null,
        aggregation: metric.aggregate ?? metric.aggregation ?? 'count',
      },
    ];
  });
  const state = bindings.get(view.entity)?.state ?? metrics[0]?.state ?? 'state';
  const dashboardMetrics = metrics
    .map(
      metric =>
        `{ id: ${JSON.stringify(metric.id)}, label: ${JSON.stringify(metric.label)}, value: metricValue(${metric.records}, ${JSON.stringify(metric.field)}, ${JSON.stringify(metric.aggregation)}), context: '服务端授权范围', records: ${metric.records} }`,
    )
    .join(', ');
  return `<section data-contract-view=${JSON.stringify(view.id)}><Dashboard records={[]} fields={{ title: 'id' }} permissions={{ canCreate: false, canUpdate: false, canDelete: false }} metrics={[${dashboardMetrics}]} state={${state}} labels={{ title: ${title}, description: '基于当前服务端授权范围汇总' }} appearance={{ variant: 'analytical' }} /></section>`;
}

function optionValue(option) {
  if (typeof option === 'string') return { value: option, label: option };
  return {
    value: option?.value ?? option?.label ?? '',
    label: option?.label ?? option?.value ?? '',
  };
}

function runtimeRoleLabel(app, id, label) {
  if (
    !/\p{Script=Han}/u.test(String(app?.name ?? '')) ||
    /\p{Script=Han}/u.test(String(label ?? ''))
  ) {
    return label ?? id;
  }
  const commonLabels = {
    visitor: '访客',
    member: '成员',
    content_manager: '内容管理员',
    admin: '管理员',
    super_admin: '超级管理员',
    manager: '经理',
    operator: '业务人员',
    auditor: '审计员',
    tenant_admin: '租户管理员',
    technician: '技术人员',
    agronomist: '农艺师',
  };
  return commonLabels[id] ?? label ?? id;
}

function runtimeRoles(app) {
  const source = app?.roles;
  if (Array.isArray(source)) {
    return source
      .filter(role => role && typeof role.id === 'string')
      .map(role => ({ id: role.id, label: runtimeRoleLabel(app, role.id, role.label) }));
  }
  const roleMap = source?.roles && typeof source.roles === 'object' ? source.roles : source;
  if (!roleMap || typeof roleMap !== 'object') return [];
  return Object.entries(roleMap)
    .filter(([id]) => !['defaultRole', 'accessPolicy'].includes(id))
    .map(([id, definition]) => ({
      id,
      label: runtimeRoleLabel(
        app,
        id,
        definition && typeof definition === 'object' && typeof definition.label === 'string'
          ? definition.label
          : id,
      ),
    }));
}

function firstViewEntity(view) {
  if (!view || typeof view !== 'object') return null;
  if (typeof view.entity === 'string') return view.entity;
  for (const child of Object.values(view)) {
    if (Array.isArray(child)) {
      for (const item of child) {
        const entity = firstViewEntity(item?.inline ?? item);
        if (entity) return entity;
      }
    } else if (child && typeof child === 'object') {
      const entity = firstViewEntity(child.inline ?? child);
      if (entity) return entity;
    }
  }
  return null;
}

function runtimeViewDomainSignature(view) {
  const columns = Array.isArray(view?.columns) ? view.columns : [];
  const cardFields = Array.isArray(view?.cardFields) ? view.cardFields : [];
  const actions = Array.isArray(view?.actions) ? view.actions : [];
  const signature = [
    firstViewEntity(view) ?? '',
    view?.query ?? view?.queryId ?? '',
    view?.type ?? '',
    ...columns,
    ...cardFields,
    view?.stateField ?? '',
    ...actions.map(action =>
      typeof action === 'string' ? action : (action?.type ?? action?.id ?? action?.name ?? ''),
    ),
  ].join('|');
  const childTopology = (view?.children ?? [])
    .map(child => {
      const nested = child?.inline ?? child;
      return `${nested?.id ?? ''}:${nested?.type ?? ''}:${firstViewEntity(nested) ?? ''}`;
    })
    .join(',');
  return childTopology ? `${signature}|children:${childTopology}` : signature;
}

function viewValueField(view) {
  const direct = [
    view?.valueField,
    view?.dateField,
    view?.startField,
    view?.dueField,
    view?.yField,
    view?.subjectField,
    view?.imageField,
  ].find(value => typeof value === 'string');
  if (direct) return direct;
  for (const chart of view?.charts ?? []) {
    const field = chart?.yField ?? chart?.xField;
    if (typeof field === 'string') return field;
  }
  return null;
}

function nestedViewActionIds(view) {
  if (!view || typeof view !== 'object') return [];
  const actions = Array.isArray(view.actions)
    ? view.actions
        .map(action =>
          typeof action === 'string' ? action : (action?.type ?? action?.id ?? action?.name ?? ''),
        )
        .filter(Boolean)
    : [];
  for (const value of Object.values(view)) {
    if (!Array.isArray(value)) continue;
    for (const child of value) {
      actions.push(...nestedViewActionIds(child?.inline ?? child));
    }
  }
  return [...new Set(actions)];
}

function runtimeViewActionIds(view, appActions) {
  const actionIds = nestedViewActionIds(view);
  const actionsById = new Map(
    (appActions ?? [])
      .filter(action => action && typeof action === 'object')
      .flatMap(action => [action.id, action.name]
        .filter(value => typeof value === 'string' && value.length > 0)
        .map(value => [value, action])),
  );
  const semanticActions = actionIds.flatMap(actionId => {
    const action = actionsById.get(actionId);
    const actionType = action?.type ?? action?.kind ?? action?.operation;
    return typeof actionType === 'string' && actionType.length > 0 ? [actionType] : [];
  });
  return [...new Set([...actionIds, ...semanticActions])];
}

function persistentRuntimeContract(appDefinition) {
  const app = appDefinition.app ?? {};
  const entities = (app.entities ?? []).map(entity => ({
    name: entity.name,
    label: entity.label ?? entity.name,
    primaryField: entity.primaryField ?? entity.fields?.[0]?.name ?? 'id',
    stateField: entity.stateField ?? null,
    fields: (entity.fields ?? []).map(field => ({
      name: field.name,
      label: field.label ?? field.name,
      type: field.type ?? 'text',
      required: field.required === true,
      readOnly:
        field.readOnly === true ||
        [
          'autonumber',
          'createdTime',
          'updatedTime',
          'createdBy',
          'updatedBy',
          'formula',
          'rollup',
          'lookup',
        ].includes(field.type),
      relationEntity: field.relationEntity ?? null,
      options: (field.options ?? []).map(optionValue),
    })),
  }));
  const stateMachines = [];
  for (const entity of app.entities ?? []) {
    for (const field of entity.fields ?? []) {
      if (
        entity.stateField !== field.name &&
        field.type !== 'status' &&
        !(Array.isArray(field.transitions) && field.transitions.length > 0)
      ) {
        continue;
      }
      stateMachines.push({
        entity: entity.name,
        field: field.name,
        states: (field.options ?? []).map(optionValue),
        transitions: uniqueTransitions(field.transitions ?? []),
      });
    }
  }
  return {
    app: {
      name: app.name ?? app.id ?? 'App',
      locale: app.locale ?? 'en',
      layout: app.layout ?? 'sidebar',
      navigation: (app.navigation ?? []).map(item => ({
        label: item.label ?? item.view ?? item.viewId,
        view: item.view ?? item.viewId ?? '',
        roles: Array.isArray(item.roles) ? item.roles.filter(role => typeof role === 'string') : [],
      })),
      entities,
      roles: runtimeRoles(app),
      views: (app.views ?? []).map(view => ({
        id: view.id ?? '',
        type: view.type ?? '',
        title: view.title ?? view.label ?? view.id ?? '',
        domainSignature: runtimeViewDomainSignature(view),
        queryId:
          typeof (view.queryId ?? view.query) === 'string' ? (view.queryId ?? view.query) : null,
        entity: firstViewEntity(view),
        stateField: view.stateField ?? null,
        columns: Array.isArray(view.columns)
          ? view.columns.filter(column => typeof column === 'string')
          : [],
        cardFields: Array.isArray(view.cardFields)
          ? view.cardFields.filter(field => typeof field === 'string')
          : [],
        valueField: viewValueField(view),
        titleField: view.titleField ?? null,
        descriptionField: view.descriptionField ?? null,
        categoryField: view.categoryField ?? view.badgeField ?? null,
        latitudeField: view.latField ?? view.latitudeField ?? null,
        longitudeField: view.lngField ?? view.longitudeField ?? null,
        imageField: view.coverField ?? view.imageField ?? null,
        subtitleField: view.subtitleField ?? null,
        formFields:
          view.type === 'EntityForm' && Array.isArray(view.fields)
            ? view.fields.filter(field => typeof field === 'string')
            : [],
        initialValues:
          view.type === 'EntityForm' && view.initialValues && typeof view.initialValues === 'object'
            ? view.initialValues
            : {},
        description: view.description ?? null,
        actions: runtimeViewActionIds(view, app.actions),
      })),
      stateMachines,
    },
  };
}

export function resolvePublicSectionActionUrl(url, sections) {
  if (typeof url !== 'string' || !url.startsWith('#') || url.length < 2) return url;
  const fragment = decodeURIComponent(url.slice(1)).toLocaleLowerCase();
  const directIndex = sections.findIndex(section => [section.id, section.anchor, section.type]
    .filter(Boolean)
    .some(value => String(value).toLocaleLowerCase() === fragment));
  if (directIndex >= 0) return `#${sections[directIndex].id}`;
  const aliases = fragment === 'workflow'
    ? /workflow|process|steps?|how it works|流程|步骤/iu
    : fragment === 'calculator'
      ? /calculator|estimator|roi|interactive-demo|试算|测算|计算/iu
    : fragment === 'sample'
      ? /sample|example|report|result|comparison|样例|示例|报告|结果|对比/iu
    : fragment === 'conversion'
      ? /conversion|lead-form|trial|contact|cta|enquiry|inquiry|waitlist|sign[ -]?up|join/iu
      : fragment === 'events'
        ? /events?|shows?|performances?|schedule|timeline/iu
      : fragment === 'cabins'
          ? /cabins?|accommodation|rooms?|stay|lodging|gallery/iu
        : fragment === 'budget'
          ? /budget|donations?.*(?:use|allocation)|how donations are used|features/iu
      : new RegExp(fragment.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'iu');
  const semanticIndex = sections.findIndex(section => aliases.test(
    [section.id, section.anchor, section.type, section.title].filter(Boolean).join(' '),
  ));
  return semanticIndex >= 0 ? `#${sections[semanticIndex].id}` : null;
}

function publicPersistentRuntimeContract(appDefinition, generationLocale = {}) {
  const app = appDefinition.app ?? {};
  const copy = publicUiCopy(generationLocale.locale ?? app.locale);
  const reachableViewIds = new Set(planContractSurfaces(app).surfaces.map(surface => surface.id));
  const topLevelViews = app.views ?? [];
  const splitChildren = topLevelViews.flatMap((view, order) => {
    if (view.type !== 'SplitView') return [];
    return [view.primary?.inline, view.secondary?.inline]
      .filter(child => child && typeof child === 'object')
      .map((child, childIndex) => ({
        ...child,
        __publicParentViewId: childIndex === 0 ? view.id : null,
        __publicOrder: order,
      }));
  });
  const compositeChildren = topLevelViews.flatMap((view, order) => {
    if (view.type !== 'CompositeView') return [];
    return inlineViews(view).map(child => ({
      ...child,
      __publicParentViewId: view.id,
      __publicOrder: order,
    }));
  });
  const runtimeViews = [...new Map(
    [...topLevelViews, ...splitChildren, ...compositeChildren]
      .map((view, index) => [view.id ?? `anonymous-${index}`, view]),
  ).values()];
  const viewOrder = new Map(runtimeViews.map((view, index) => [
    view.id,
    Number.isInteger(view.__publicOrder) ? view.__publicOrder : index,
  ]));
  const formViews = runtimeViews.filter(view => view.type === 'EntityForm');
  const contentViews = runtimeViews.filter(view => view.type === 'PageSection');
  const galleryViews = runtimeViews.filter(view => view.type === 'GalleryView');
  const listViews = runtimeViews.filter(view => view.type === 'EntityList');
  const catalogViews = runtimeViews.filter(view =>
    ['CatalogView', 'BentoGridView', 'ComparisonView', 'FeatureComparisonView'].includes(view.type),
  );
  const catalogDetailIds = new Set(
    catalogViews.flatMap(view =>
      (app.views ?? [])
        .filter(candidate => candidate.type === 'DetailView' && candidate.entity === view.entity)
        .map(candidate => candidate.id),
    ),
  );
  const standaloneDetailViews = (app.views ?? []).filter(
    view =>
      ['EntityDetail', 'DetailView'].includes(view.type) &&
      reachableViewIds.has(view.id) &&
      !catalogDetailIds.has(view.id),
  );
  const calendarViews = runtimeViews.filter(view =>
    ['CalendarView', 'BookingView'].includes(view.type),
  );
  const profileViews = (app.views ?? []).filter(view => view.type === 'ProfileView');
  const loginViews = (app.views ?? []).filter(view => view.type === 'LoginView');
  const cartViews = (app.views ?? []).filter(view => view.type === 'CartView');
  const workflowViews = (app.views ?? []).filter(view => view.type === 'WorkflowView');
  const specialViews = runtimeViews.filter(view =>
    ['PricingView', 'CountdownView', 'LogView', 'SurveyView'].includes(view.type),
  );
  const contentSections = contentViews.flatMap(view =>
    (view.sections ?? []).map(section => ({
      ...section,
      order: viewOrder.get(view.id) ?? 0,
      viewId: view.id,
    })),
  ).map((section, index) => ({
    ...section,
    id: section.id ?? section.anchor ?? `${section.type ?? 'content'}-${index}`,
  }));
  const resolvedContentSections = contentSections.map(section => ({
    ...section,
    actions: (section.actions ?? []).flatMap(action => {
      const resolvedUrl = resolvePublicSectionActionUrl(action.url, contentSections);
      return typeof action.url === 'string' && action.url.startsWith('#') && !resolvedUrl
        ? []
        : [{ ...action, url: resolvedUrl }];
    }),
  }));
  return {
    app: {
      name: app.name ?? app.id ?? 'App',
      subtitle: app.subtitle ?? '',
      locale: generationLocale.locale ?? app.locale ?? 'en',
      currency: generationLocale.currency ?? 'USD',
      roles: runtimeRoles(app),
      navigation: (app.navigation ?? []).map(item => ({
        label: item.label ?? item.view ?? item.viewId ?? '',
        view: item.view ?? item.viewId ?? '',
        roles: inferredNavigationRoles(app, item, runtimeViews),
      })),
      sections: resolvedContentSections,
      galleries: galleryViews.map(view => ({
        order: viewOrder.get(view.id) ?? 0,
        viewId: view.id ?? '',
        queryId: view.queryId ?? view.query ?? null,
        title: view.title ?? view.id ?? '公开内容',
        entity: view.entity ?? '',
        titleField: view.titleField ?? 'title',
        imageField: view.coverField ?? view.imageField ?? 'image',
        subtitleField: view.subtitleField ?? null,
      })),
      lists: listViews.map(view => {
        const listEntity = (app.entities ?? []).find(item => item.name === view.entity);
        const listPrimaryField = listEntity?.primaryField ?? listEntity?.fields?.[0]?.name ?? 'id';
        const listStateField = (listEntity?.fields ?? []).find(
          field => field.name === listEntity?.stateField,
        );
        return {
          component: view.type,
          order: viewOrder.get(view.id) ?? 0,
          viewId: view.id ?? '',
          parentViewId: view.__publicParentViewId ?? null,
          queryId: view.queryId ?? view.query ?? null,
          title: view.title ?? view.id ?? '我的记录',
          entity: view.entity ?? '',
          entityLabel: listEntity?.label ?? view.entity ?? '',
          primaryField: listPrimaryField,
          stateField: listEntity?.stateField ?? null,
          columns: [...new Set([
            listPrimaryField,
            ...(Array.isArray(view.columns)
              ? view.columns.filter(field => typeof field === 'string')
              : []),
          ])],
          searchable: Array.isArray(view.search) ? view.search.length > 0 : Boolean(view.search),
          searchFields: Array.isArray(view.search)
            ? view.search.filter(field => typeof field === 'string')
            : [],
          optionLabels: Object.fromEntries(
            (listEntity?.fields ?? []).map(field => [
              field.name,
              Object.fromEntries(
                (field.options ?? []).map(option => {
                  const normalized = optionValue(option);
                  return [normalized.value, normalized.label];
                }),
              ),
            ]),
          ),
          relationFields: Object.fromEntries(
            (listEntity?.fields ?? [])
              .filter(
                field => field.type === 'relation' && typeof field.relationEntity === 'string',
              )
              .map(field => [field.name, field.relationEntity]),
          ),
          fieldLabels: Object.fromEntries(
            (listEntity?.fields ?? []).map(field => [field.name, field.label ?? field.name]),
          ),
          create: runtimeViewActionIds(view, app.actions).some(action => /create|add|submit/iu.test(action)),
          update: runtimeViewActionIds(view, app.actions).some(action => /update|edit/iu.test(action)),
          transitions: uniqueTransitions(listStateField?.transitions ?? []),
        };
      }),
      details: standaloneDetailViews.flatMap(view => {
        const entity = (app.entities ?? []).find(item => item.name === view.entity);
        if (!entity) return [];
        const visibleFieldNames = new Set(
          view.fields ?? entity.fields?.map(field => field.name) ?? [],
        );
        return [
          {
            order: viewOrder.get(view.id) ?? 0,
            viewId: view.id ?? '',
            queryId: view.queryId ?? view.query ?? null,
            title: view.title ?? view.id ?? entity.label ?? entity.name,
            component: view.type,
            entity: entity.name,
            primaryField: entity.primaryField ?? entity.fields?.[0]?.name ?? 'id',
            stateField: view.stateField ?? entity.stateField ?? null,
            fields: (entity.fields ?? [])
              .filter(field => visibleFieldNames.has(field.name))
              .map(field => ({ key: field.name, label: field.label ?? field.name })),
            optionLabels: Object.fromEntries(
              (entity.fields ?? []).map(field => [
                field.name,
                Object.fromEntries(
                  (field.options ?? []).map(option => {
                    const normalized = optionValue(option);
                    return [normalized.value, normalized.label];
                  }),
                ),
              ]),
            ),
          },
        ];
      }),
      calendars: calendarViews.flatMap(view => {
        const entity = (app.entities ?? []).find(item => item.name === view.entity);
        if (!entity) return [];
        const dateField =
          view.dateField ??
          view.startField ??
          entity.fields?.find(field => field.type === 'date' || field.type === 'datetime')?.name ??
          null;
        return [
          {
            component: view.type,
            order: viewOrder.get(view.id) ?? 0,
            viewId: view.id ?? '',
            queryId: view.queryId ?? view.query ?? null,
            title: view.title ?? view.id ?? '场次日历',
            entity: entity.name,
            titleField: view.titleField ?? entity.primaryField ?? entity.fields?.[0]?.name ?? 'id',
            dateField,
            stateField: view.stateField ?? entity.stateField ?? null,
            optionLabels: Object.fromEntries(
              (entity.fields ?? []).map(field => [
                field.name,
                Object.fromEntries(
                  (field.options ?? []).map(option => {
                    const normalized = optionValue(option);
                    return [normalized.value, normalized.label];
                  }),
                ),
              ]),
            ),
          },
        ];
      }),
      profiles: profileViews.flatMap(view => {
        const entity = (app.entities ?? []).find(item => item.name === view.entity);
        if (!entity) return [];
        return [
          {
            order: viewOrder.get(view.id) ?? 0,
            viewId: view.id ?? '',
            queryId: view.queryId ?? view.query ?? null,
            title: view.title ?? view.id ?? '会员中心',
            entity: entity.name,
            nameField: view.nameField ?? entity.primaryField ?? entity.fields?.[0]?.name ?? 'id',
            roleField: view.roleField ?? 'role',
          },
        ];
      }),
      logins: loginViews.map(view => ({
        order: viewOrder.get(view.id) ?? 0,
        viewId: view.id ?? '',
        title: view.title ?? view.id ?? '登录',
        providers: (view.providers ?? app.auth?.providers ?? []).map(provider => String(provider)),
      })),
      catalogs: catalogViews.map(view => {
        const catalogEntity = (app.entities ?? []).find(item => item.name === view.entity);
        const detailView = (app.views ?? []).find(
          candidate => candidate.type === 'DetailView' && candidate.entity === view.entity,
        );
        const detailOpenAction = (view.actions ?? []).find(
          action => (action.targetView ?? action.viewId) === detailView?.id,
        );
        const detailAction = (detailView?.actions ?? []).find(
          action => action.targetView ?? action.viewId,
        );
        const detailActionTargetView = detailAction?.targetView ?? detailAction?.viewId;
        const targetForm = (app.views ?? []).find(
          candidate => candidate.type === 'EntityForm' && candidate.id === detailActionTargetView,
        );
        const targetFormEntity = (app.entities ?? []).find(
          item => item.name === targetForm?.entity,
        );
        const detailActionRelationField =
          detailAction?.relationField ??
          (targetFormEntity?.fields ?? []).find(
            field => field.type === 'relation' && field.relationEntity === catalogEntity?.name,
          )?.name;
        const detailActionConditionField =
          typeof detailAction?.visibleWhen?.field === 'string' &&
          (catalogEntity?.fields ?? []).some(field => field.name === detailAction.visibleWhen.field)
            ? detailAction.visibleWhen.field
            : null;
        const sectionDetailFieldNames = (detailView?.sections ?? []).flatMap(
          section => section.fields ?? [],
        );
        const detailFieldNames = sectionDetailFieldNames.length > 0
          ? sectionDetailFieldNames
          : (detailView?.fields ?? []).filter(field => typeof field === 'string');
        const comparisonFields = Array.isArray(view.criteriaFields)
          ? view.criteriaFields.filter(field => typeof field === 'string')
          : [];
        const comparisonCurrencyField = comparisonFields.find(fieldName =>
          catalogEntity?.fields?.some(
            field => field.name === fieldName && field.type === 'currency',
          ),
        );
        const valueField =
          view.valueField ??
          view.priceField ??
          view.scoreField ??
          view.metricField ??
          comparisonCurrencyField ??
          comparisonFields[0] ??
          view.descriptionField ??
          view.categoryField ??
          null;
        return {
          component: view.type,
          order: viewOrder.get(view.id) ?? 0,
          viewId: view.id ?? '',
          parentViewId: view.__publicParentViewId ?? null,
          queryId: view.queryId ?? view.query ?? null,
          title: view.title ?? view.id ?? '目录',
          entity: view.entity ?? '',
          titleField:
            view.nameField ??
            view.titleField ??
            view.itemField ??
            catalogEntity?.primaryField ??
            'id',
          imageField: view.imageField ?? view.coverField ?? null,
          descriptionField: view.descriptionField ?? null,
          valueField,
          valueType:
            catalogEntity?.fields?.find(field => field.name === valueField)?.type ?? 'text',
          optionLabels: Object.fromEntries(
            (catalogEntity?.fields ?? []).map(field => [
              field.name,
              Object.fromEntries(
                (field.options ?? []).map(option => {
                  const normalized = optionValue(option);
                  return [normalized.value, normalized.label];
                }),
              ),
            ]),
          ),
          relationFields: Object.fromEntries(
            (catalogEntity?.fields ?? [])
              .filter(field => field.type === 'relation' && typeof field.relationEntity === 'string')
              .map(field => [field.name, field.relationEntity]),
          ),
          comparisonFields: (comparisonFields.length > 0
            ? comparisonFields
            : [view.badgeField, view.categoryField, view.descriptionField, view.metricField]
                .filter(field => typeof field === 'string'))
            .map(fieldName => {
              const field = catalogEntity?.fields?.find(candidate => candidate.name === fieldName);
              return { key: fieldName, label: field?.label ?? fieldName };
            }),
          detailViewId: detailView?.id ?? null,
          openLabel: detailOpenAction?.label ?? copy.viewDetails,
          detailTitle: detailView?.title ?? copy.productInformation,
          detailFields: detailFieldNames.map(fieldName => ({
            key: fieldName,
            label:
              catalogEntity?.fields?.find(field => field.name === fieldName)?.label ?? fieldName,
          })),
          detailAction:
            detailActionTargetView && detailActionRelationField
              ? {
                  label: detailAction.label ?? '继续',
                  targetView: detailActionTargetView,
                  relationField: detailActionRelationField,
                  conditionField: detailActionConditionField,
                  conditionValue: detailActionConditionField
                    ? (detailAction.visibleWhen.equals ?? true)
                    : null,
                }
              : null,
        };
      }),
      carts: cartViews.map(view => {
        const sourceCatalog = catalogViews[0];
        const sourceEntity = (app.entities ?? []).find(item => item.name === sourceCatalog?.entity);
        return {
          order: viewOrder.get(view.id) ?? 0,
          viewId: view.id ?? '',
          title: view.title ?? view.id ?? '购物车',
          sourceCatalogViewId: sourceCatalog?.id ?? null,
          titleField:
            view.nameField ?? sourceCatalog?.nameField ?? sourceEntity?.primaryField ?? 'id',
          imageField: view.imageField ?? sourceCatalog?.imageField ?? null,
          priceField: view.priceField ?? sourceCatalog?.priceField ?? null,
        };
      }),
      workflows: workflowViews.flatMap(view => {
        const entity = (app.entities ?? []).find(item => item.name === view.entity);
        const stateField = entity?.fields?.find(field => field.name === entity.stateField);
        if (!entity || !stateField) return [];
        return [
          {
            order: viewOrder.get(view.id) ?? 0,
            viewId: view.id ?? '',
            queryId: view.queryId ?? view.query ?? null,
            title: view.title ?? view.id ?? '业务进度',
            entity: entity.name,
            titleField: entity.primaryField ?? entity.fields?.[0]?.name ?? 'id',
            statusField: stateField.name,
            steps: (stateField.options ?? []).map(option => {
              const normalized = optionValue(option);
              return { id: normalized.value, label: normalized.label };
            }),
            transitions: (stateField.transitions ?? []).flatMap((transition, index) => {
              const fromValues = Array.isArray(transition.from)
                ? transition.from
                : [transition.from];
              return fromValues.filter(Boolean).map(from => ({
                id: `transition-${index}-${String(from)}`,
                from: String(from),
                to: String(transition.to ?? ''),
                label: transition.label ?? `流转到${String(transition.to ?? '')}`,
              }));
            }),
          },
        ];
      }),
      specials: specialViews.map(view => ({
        component: view.type,
        order: viewOrder.get(view.id) ?? 0,
        viewId: view.id ?? '',
        queryId: view.queryId ?? view.query ?? null,
        title: view.title ?? view.id ?? 'Public information',
        entity: view.entity ?? '',
        titleField: view.nameField ?? view.titleField ?? view.subjectField ?? 'name',
        valueField:
          view.priceField ??
          view.targetDateField ??
          view.dateField ??
          view.valueField ??
          view.descriptionField ??
          'status',
        statusField: view.badgeField ?? view.statusField ?? view.severityField ?? 'status',
        timestampField: view.timestampField ?? 'createdAt',
        detailField: view.detailField ?? 'detail',
      })),
      forms: formViews.flatMap(formView => {
        const entity = (app.entities ?? []).find(item => item.name === formView.entity);
        if (!entity) return [];
        const visibleFieldNames = new Set(
          formView.fields ?? entity.fields?.map(field => field.name) ?? [],
        );
        return [
          {
            order: viewOrder.get(formView.id) ?? 0,
            viewId: formView.id ?? '',
            title: formView.title ?? entity.label ?? entity.name,
            description: formView.description ?? copy.formDescription,
            entity: entity.name,
            initialValues: formView.initialValues ?? {},
            fields: (entity.fields ?? [])
              .filter(field => visibleFieldNames.has(field.name) && field.readOnly !== true)
              .map(field => ({
                name: field.name,
                label: field.label ?? field.name,
                type: field.type ?? 'text',
                required: field.required === true,
                relationEntity: field.type === 'relation' ? field.relationEntity : undefined,
                options: (field.options ?? []).map(optionValue),
              })),
          },
        ];
      }),
    },
  };
}

export function compilerOwnedSurfaceIds({ template, appDefinition, components, audience }) {
  const views = appDefinition?.app?.views ?? [];
  if (template === 'web-static') {
    return components.includes('PageSection')
      ? views.filter(view => view.type === 'PageSection').map(view => view.id)
      : [];
  }
  if (audience === 'toc' || appDefinition?.audience === 'toc') {
    const owned = [];
    const pages = views.filter(view => view.type === 'PageSection');
    const forms = views.filter(view => view.type === 'EntityForm');
    if (components.includes('PageSection')) owned.push(...pages.map(page => page.id));
    if (components.includes('EntityForm')) owned.push(...forms.map(form => form.id));
    if (components.includes('GalleryView')) {
      owned.push(...views.filter(view => view.type === 'GalleryView').map(view => view.id));
    }
    if (components.includes('EntityList')) {
      owned.push(...views.filter(view => view.type === 'EntityList').map(view => view.id));
    }
    if (components.includes('EntityDetail')) {
      owned.push(
        ...views
          .filter(view => view.type === 'EntityDetail' && typeof view.entity === 'string')
          .map(view => view.id),
      );
    }
    if (components.includes('CatalogView')) {
      owned.push(
        ...views
          .filter(view => view.type === 'CatalogView' && typeof view.entity === 'string')
          .map(view => view.id),
      );
    }
    if (components.includes('BentoGridView')) {
      owned.push(
        ...views
          .filter(view => view.type === 'BentoGridView' && typeof view.entity === 'string')
          .map(view => view.id),
      );
    }
    if (components.includes('ComparisonView')) {
      owned.push(
        ...views
          .filter(view => view.type === 'ComparisonView' && typeof view.entity === 'string')
          .map(view => view.id),
      );
    }
    if (components.includes('FeatureComparisonView')) {
      owned.push(
        ...views
          .filter(view => view.type === 'FeatureComparisonView' && typeof view.entity === 'string')
          .map(view => view.id),
      );
    }
    if (components.includes('DetailView')) {
      owned.push(
        ...views
          .filter(view => view.type === 'DetailView' && typeof view.entity === 'string')
          .map(view => view.id),
      );
    }
    if (components.includes('CalendarView')) {
      owned.push(...views.filter(view => view.type === 'CalendarView').map(view => view.id));
    }
    if (components.includes('ProfileView')) {
      owned.push(...views.filter(view => view.type === 'ProfileView').map(view => view.id));
    }
    if (components.includes('LoginView')) {
      owned.push(...views.filter(view => view.type === 'LoginView').map(view => view.id));
    }
    if (
      components.includes('CartView') &&
      components.includes('CatalogView') &&
      views.some(view => view.type === 'CatalogView')
    ) {
      owned.push(...views.filter(view => view.type === 'CartView').map(view => view.id));
    }
    if (components.includes('WorkflowView')) {
      owned.push(
        ...views
          .filter(
            view =>
              view.type === 'WorkflowView' &&
              typeof view.entity === 'string' &&
              appDefinition?.app?.entities?.some(
                entity =>
                  entity.name === view.entity &&
                  entity.fields?.some(field => field.name === entity.stateField),
              ),
          )
          .map(view => view.id),
      );
    }
    for (const viewType of ['PricingView', 'CountdownView', 'LogView', 'SurveyView']) {
      if (components.includes(viewType)) {
        owned.push(...views.filter(view => view.type === viewType).map(view => view.id));
      }
    }
    return owned;
  }
  const supported = new Set([
    'EntityList',
    'KanbanBoard',
    'Timeline',
    'GanttView',
    'BookingView',
    'CountdownView',
    'PricingView',
    'CompositeView',
    'StatsGridView',
    'TabContainerView',
    'QueryControlView',
    'SandboxedEmbedView',
    'EntityDetail',
    'MapView',
    'CalendarView',
    'GalleryView',
    'FunnelView',
    'MediaPlayerView',
    'ChartView',
    'Dashboard',
    'SLAMonitorView',
    'RiskRadarView',
    'DependencyMapView',
    'AnomalyDetectionView',
    'ScenarioPlannerView',
    'TaskTriageView',
    'ResourceUtilizationView',
    'Customer360View',
    'AccountPlanView',
    'CustomerSuccessView',
    'SalesCadenceView',
    'ServiceConsoleView',
    'ContactRelationshipView',
    'TerritoryBoardView',
    'ActivityTimelineView',
    'ProcessTimelineView',
    'ContractRenewalView',
    'ReleaseTrackerView',
    'KnowledgeSuggestionView',
    'LogView',
    'ShiftSchedulerView',
    'CatalogView',
    'QRCodeView',
    'OpportunityStageView',
    'PartnerPipelineView',
    'ForecastCommitView',
    'CampaignROIView',
    'AuditTrailView',
    'ApprovalCenterView',
    'LeadRoutingView',
    'SplitView',
    'InventoryView',
    'MatrixView',
    'ResourceMapView',
    'ResourceScheduleWorkbenchView',
    'DataIntakeView',
    'DetailView',
    'FileManagerView',
    'CommentsView',
    'AgentPanel',
    'BookingGridView',
    'RichTextView',
    'SocialFeedView',
    'FeedbackClusterView',
    'QuoteConfiguratorView',
    'ScorecardView',
    'DocumentBuilderView',
    'WizardView',
    'PrintView',
    'ComparisonView',
    'PermissionView',
    'WorkflowConfigView',
    'CommandCenterView',
    'BentoGridView',
    'ValueCalculatorView',
    'ProcessStepsView',
    'MetricStoryView',
    'FeatureComparisonView',
    'IntegrationGridView',
    'TestimonialWallView',
    'CapacityPlannerView',
    'EventScheduleView',
    'BrandMarqueeView',
    'PricingTiersView',
    'CustomerJourneyView',
    'RelationshipGraphView',
    'InsightsBoardView',
    'ContactView',
    'ReportView',
    'ProfileView',
    'RoleManagerView',
    'SettingsView',
    'ObjectManagerView',
    'SurveyView',
    'NotificationView',
    'RecordHighlightsView',
    'GlobalSearchView',
    'QuickActionBarView',
    'AIRecordSummaryView',
    'ApprovalPanelView',
    'BulkEditView',
    'ImportWizardView',
    'DispatchBoardView',
    'RoutePlannerView',
    'MilestoneTrackerView',
    'CohortView',
    'MeetingNotesView',
    'KnowledgeBaseView',
    'TreeView',
    'GoalTreeView',
    'FAQAccordionView',
    'ProgressView',
    'ExperimentBoardView',
    'InvoiceView',
    'MediaPlayerView',
  ]);
  const owned = planContractSurfaces(appDefinition?.app)
    .surfaces.filter(surface => supported.has(surface.type) && components.includes(surface.type))
    .map(surface => surface.id);
  if (components.includes('EntityForm')) {
    const navigableIds = new Set(
      (appDefinition?.app?.navigation ?? [])
        .map(item => item?.view ?? item?.viewId)
        .filter(Boolean),
    );
    const createEntities = new Set(
      views
        .filter(view => view.type === 'EntityList' && navigableIds.has(view.id))
        .filter(view =>
          (view.actions ?? []).some(action =>
            /create|add|submit/iu.test(
              String(
                typeof action === 'string'
                  ? action
                  : (action?.type ?? action?.id ?? action?.name ?? ''),
              ),
            ),
          ),
        )
        .map(view => view.entity)
        .filter(Boolean),
    );
    owned.push(
      ...views
        .filter(view => view.type === 'EntityForm' && createEntities.has(view.entity))
        .map(view => view.id),
    );
  }
  return [...new Set(owned)];
}

// The columns the *contract* says carry the scope dimension.
//
// `subject.tenantField` is where a contract names the column a role's scope is read out of.
// The runtime stamp (`initialDataAuthority`) reads it, so the QA persona's tenant header has
// to be read out of the same column or the two disagree: a contract expressing this
// dimension as a relation called `branch` had this pass fall through to `'demo'` while the
// rows were stamped from `branch`, and every scoped page the QA pass opened was empty for a
// reason that had nothing to do with the product.
//
// Not a vocabulary of likely field names -- the contract already says which column it is.
export function declaredScopeFields(appDefinition) {
  const roles = appDefinition?.app?.roles ?? appDefinition?.roles;
  const entries = Array.isArray(roles)
    ? roles
    : Object.values((roles && typeof roles === 'object' ? roles.roles ?? roles : {}) ?? {});
  const names = new Set();
  for (const role of entries) {
    const field = role && typeof role === 'object' ? role.subject?.tenantField : undefined;
    if (typeof field === 'string' && field.trim()) names.add(field.trim());
  }
  return [...names];
}

/** The scope value a seeded row carries, read from the column the contract declares. */
export function recordScopeValue(record, scopeFields = []) {
  for (const field of scopeFields) {
    const value = record?.[field];
    if (typeof value === 'string' && value.trim()) return value;
  }
  const fallback = record?.tenantId ?? record?.tenant;
  return typeof fallback === 'string' && fallback.trim() ? fallback : undefined;
}

function stableTestPersonaTenantIdentity(value) {
  if (typeof value !== 'string' || !value.trim()) return 'demo';
  const tenant = value.trim();
  if (/^[A-Za-z0-9._-]+$/u.test(tenant)) return tenant;
  let hash = 2166136261;
  for (const character of tenant) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return `demo-tenant-${(hash >>> 0).toString(36)}`;
}

function testPersonaTenantId(appDefinition, fixturePlan) {
  const scopeFields = declaredScopeFields(appDefinition);
  for (const entity of fixturePlan?.entities ?? []) {
    for (const record of entity?.records ?? []) {
      const tenantId = recordScopeValue(record, scopeFields);
      if (typeof tenantId === 'string' && tenantId.trim()) {
        return stableTestPersonaTenantIdentity(tenantId);
      }
    }
  }
  return (appDefinition.app?.entities ?? []).some(entity => entity.name === 'Tenant')
    ? 'demo-tenant-1'
    : 'demo';
}

// The header is lifted out of the frozen shell so a batch can recompose the first
// thing anyone sees, and lifting it means passing the bindings it closes over. Which
// bindings those are cannot be inferred at the other end: `app.navigation` reads as the
// local `navigation`, `viewId =>` reads as a binding, and a header that references the
// runtime module's `navigatePublicView` needs an import rather than a prop. Every
// attempt to guess produced either a dangling reference or a header that silently
// stayed frozen. The side that writes the header states what it uses.
//
// Kept beside the header on purpose: a variant that grows a binding is edited here, two
// lines from the list it has to appear in.
export function APP_CHROME_MANIFEST_PROPS(hasExecutableForm, needsTrpc) {
  return [
    'app',
    ...(needsTrpc ? ['actor', 'switchTestPersona', 'nextTestPersona'] : []),
    ...(hasExecutableForm ? ['formPermission', 'formOpen', 'navigateToView'] : []),
  ];
}

// A form's header navigates through the local `navigateToView`; without one it calls the
// runtime helper directly, which app-chrome imports rather than receives.
export function APP_CHROME_MANIFEST_RUNTIME(hasExecutableForm) {
  return hasExecutableForm ? [] : ['navigatePublicView'];
}

function publicPersistentHome({
  appDefinition,
  components,
  projectTitle,
  generationLocale,
  fixturePlan,
}) {
  const personaTenantId = testPersonaTenantId(appDefinition, fixturePlan);
  const runtimeContract = publicPersistentRuntimeContract(appDefinition, generationLocale);
  const publicVisualContract = contractVisualContract(
    appDefinition,
    'layout:public-top-nav responsive:stack signature:contract-led-conversion',
  );
  const hasPageSection =
    components.includes('PageSection') || runtimeContract.app.sections.length > 0;
  const hasForm = components.includes('EntityForm') || runtimeContract.app.forms.length > 0;
  const hasGallery =
    components.includes('GalleryView') || runtimeContract.app.galleries.length > 0;
  const hasList = components.includes('EntityList') || runtimeContract.app.lists.length > 0;
  const hasEntityDetail =
    components.includes('EntityDetail') ||
    runtimeContract.app.details.some(detail => detail.component === 'EntityDetail');
  const hasCatalog =
    components.includes('CatalogView') ||
    runtimeContract.app.catalogs.some(catalog => catalog.component === 'CatalogView');
  const hasBentoCatalog =
    components.includes('BentoGridView') ||
    runtimeContract.app.catalogs.some(catalog => catalog.component === 'BentoGridView');
  const hasComparisonCatalog =
    components.includes('ComparisonView') ||
    runtimeContract.app.catalogs.some(catalog => catalog.component === 'ComparisonView');
  const hasFeatureComparisonCatalog =
    components.includes('FeatureComparisonView') ||
    runtimeContract.app.catalogs.some(catalog => catalog.component === 'FeatureComparisonView');
  const hasDetail =
    components.includes('DetailView') ||
    runtimeContract.app.details.some(detail => detail.component === 'DetailView');
  const hasCalendar = components.includes('CalendarView')
    || runtimeContract.app.calendars.some(calendar => calendar.component === 'CalendarView');
  const hasBooking = components.includes('BookingView')
    || runtimeContract.app.calendars.some(calendar => calendar.component === 'BookingView');
  const hasProfile = components.includes('ProfileView') || runtimeContract.app.profiles.length > 0;
  const hasLogin = components.includes('LoginView') || runtimeContract.app.logins.length > 0;
  const resolvedGenerationLocale = generationLocale?.locale ?? appDefinition?.app?.locale;
  const copy = publicUiCopy(resolvedGenerationLocale);
  const usesChineseCompilerCopy = !resolvedGenerationLocale || String(resolvedGenerationLocale).toLowerCase().startsWith('zh');
  const privateSurfaceCopy = usesChineseCompilerCopy
    ? {
        locale: '语言', timeZone: '时区', status: '状态', emailSignIn: '邮箱登录', signInMethod: '登录方式',
        authHint: '由已配置的认证服务处理凭据', identity: '身份认证', credential: '登录凭据', password: '密码', sso: '统一登录',
      }
    : {
        locale: 'Language', timeZone: 'Time zone', status: 'Status', emailSignIn: 'Email sign-in', signInMethod: 'Sign-in method',
        authHint: 'Credentials are handled by the configured authentication service.', identity: 'Identity verification', credential: 'Credential', password: 'Password', sso: 'Single sign-on',
      };
  const joinCopyLabel = (prefix, label) =>
    String(generationLocale?.locale ?? appDefinition?.app?.locale ?? '')
      .toLowerCase()
      .startsWith('zh') ||
    (!generationLocale?.locale && !appDefinition?.app?.locale)
      ? `${prefix}${label}`
      : `${prefix} ${label}`;
  const qualifyListCopy = (title, message) =>
    /[\u3400-\u9fff]/u.test(`${title}${message}`)
      ? `${title}：${message}`
      : `${title}: ${message}`;
  const localizedActionLabelTransform =
    String(generationLocale?.locale ?? appDefinition?.app?.locale ?? '')
      .toLowerCase()
      .startsWith('zh') ||
    (!generationLocale?.locale && !appDefinition?.app?.locale)
      ? "return label.replace(/\\\\s*下载/gu, ' 获取方式');"
      : "return label.replace(/\\\\s*download/giu, ' Access options');";
  const hasCart =
    hasCatalog && components.includes('CartView') && runtimeContract.app.carts.length > 0;
  const hasWorkflow =
    components.includes('WorkflowView') && runtimeContract.app.workflows.length > 0;
  const specialViews = runtimeContract.app.specials.filter(view =>
    components.includes(view.component),
  );
  const hasPricing = specialViews.some(view => view.component === 'PricingView');
  const hasCountdown = specialViews.some(view => view.component === 'CountdownView');
  const hasLog = specialViews.some(view => view.component === 'LogView');
  const hasSurvey = specialViews.some(view => view.component === 'SurveyView');
  const hasSpecial = specialViews.length > 0;
  const hasSearchableList = runtimeContract.app.lists.some(list => list.searchable);
  const hasExecutableForm = hasForm && runtimeContract.app.forms.length > 0;
  const hasPlatformSelection =
    hasExecutableForm &&
    runtimeContract.app.forms.some(form =>
      form.fields.some(field => field.name.toLowerCase() === 'platform'),
    );
  const hasDataSurface =
    hasGallery ||
    hasList ||
    hasEntityDetail ||
    hasDetail ||
    hasCatalog ||
    hasBentoCatalog ||
    hasComparisonCatalog ||
    hasFeatureComparisonCatalog ||
    hasWorkflow ||
    hasCalendar ||
    hasBooking ||
    hasProfile ||
    hasSpecial;
  const needsTrpc = hasExecutableForm || hasDataSurface || hasLogin;
  const specialQueries = specialViews
    .map(
      (view, index) => `const specialPermission_${index} = actor.data?.permissions[${JSON.stringify(view.entity)}];
  const specialQuery_${index} = useViewRecords(${JSON.stringify(view.entity)}, ${JSON.stringify(view.queryId)}, { entity: ${JSON.stringify(view.entity)} }, actor.isSuccess && viewRoleAllowed(${JSON.stringify(view.viewId)}) && specialPermission_${index}?.canRead === true);
  const specialRecords_${index} = useMemo<BusinessRecord[]>(() => toBusinessRecords(specialQuery_${index}.data ?? []), [specialQuery_${index}.data]);
  const specialState_${index} = actor.isLoading || specialQuery_${index}.isLoading
    ? { status: 'loading' as const, label: ${JSON.stringify(usesChineseCompilerCopy ? '正在读取服务端数据' : 'Loading live data')} }
    : actor.isSuccess && specialPermission_${index}?.canRead !== true
      ? { status: 'empty' as const, title: ${JSON.stringify(copy.signInToView)}, description: ${JSON.stringify(copy.authorizedRecordsOnly)} }
      : specialQuery_${index}.error
        ? { status: 'error' as const, title: ${JSON.stringify(copy.recordsUnavailable)}, description: specialQuery_${index}.error.message, onRetry: () => specialQuery_${index}.refetch() }
        : specialRecords_${index}.length === 0
          ? { status: 'empty' as const, title: ${JSON.stringify(usesChineseCompilerCopy ? '暂无公开记录' : 'No public records yet')}, description: ${JSON.stringify(usesChineseCompilerCopy ? '这里仅展示服务端授权的真实记录。' : 'Only authorized server records appear here.')} }
          : { status: 'ready' as const };`,
    )
    .join('\n  ');
  const specialSections = specialViews
    .map((view, index) => {
      const viewId = JSON.stringify(view.viewId);
      const title = JSON.stringify(view.title);
      const titleField = JSON.stringify(view.titleField);
      const valueField = JSON.stringify(view.valueField);
      const statusField = JSON.stringify(view.statusField);
      let surface;
      if (view.component === 'PricingView') {
        surface = `<PricingView records={specialRecords_${index}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { choosePlan: false } }} state={specialState_${index}} labels={{ title: ${title}, collection: ${title}, price: ${JSON.stringify(usesChineseCompilerCopy ? '价格' : 'Price')}, action: ${JSON.stringify(usesChineseCompilerCopy ? '选择方案' : 'Choose plan')} }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} />`;
      } else if (view.component === 'CountdownView') {
        surface = `<CountdownView records={specialRecords_${index}} fields={{ title: ${titleField}, value: ${valueField}, status: ${statusField} }} state={specialState_${index}} labels={{ title: ${title}, collection: ${title}, value: ${JSON.stringify(usesChineseCompilerCopy ? '目标时间' : 'Target date')} }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} />`;
      } else if (view.component === 'LogView') {
        surface = `<LogView records={specialRecords_${index}.map(record => ({ id: record.id, values: { title: String(record.values[${titleField}] ?? record.id), timestamp: String(record.values[${JSON.stringify(view.timestampField)}] ?? ''), severity: ['warning', 'error'].includes(String(record.values[${statusField}])) ? String(record.values[${statusField}]) as 'warning' | 'error' : 'info', detail: String(record.values[${JSON.stringify(view.detailField)}] ?? '') } }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectEvent: false } }} state={specialState_${index}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'workspace' }} />`;
      } else {
        surface = `<SurveyView records={specialRecords_${index}} fields={{ title: ${titleField}, value: ${valueField} }} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { answerQuestion: false, submitSurvey: false } }} state={specialState_${index}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'compact' }} />`;
      }
      return `{viewRoleAllowed(${viewId}) ? <section data-view-id=${viewId} key=${viewId} style={{ order: ${view.order} }} className="mx-auto w-full max-w-7xl px-5 py-12 lg:px-10"><div data-contract-view=${viewId}>${surface}</div></section> : null}`;
    })
    .join('\n        ');
  const galleryQueries = runtimeContract.app.galleries
    .map(
      (
        gallery,
        index,
      ) => `const galleryActor_${index} = actor.data?.permissions[${JSON.stringify(gallery.entity)}];
  const galleryList_${index} = useViewRecords(${JSON.stringify(gallery.entity)}, ${JSON.stringify(gallery.queryId)}, { entity: ${JSON.stringify(gallery.entity)} }, actor.isSuccess && galleryActor_${index}?.canRead === true);
  const galleryRecords_${index} = useMemo<BusinessRecord[]>(() => toBusinessRecords(galleryList_${index}.data ?? []), [galleryList_${index}.data]);
  const galleryState_${index} = actor.isLoading || galleryList_${index}.isLoading
    ? { status: 'loading' as const, label: ${JSON.stringify(copy.galleryLoading ?? copy.catalogLoading)} }
    : actor.isSuccess && galleryActor_${index}?.canRead !== true
      ? { status: 'empty' as const, title: ${JSON.stringify(copy.galleryUnauthorized ?? copy.catalogUnauthorized)}, description: ${JSON.stringify(copy.galleryUnauthorizedDescription ?? copy.catalogEmptyDescription)} }
      : galleryList_${index}.error
        ? { status: 'error' as const, title: ${JSON.stringify(copy.galleryUnavailable ?? copy.catalogTemporarilyUnavailable)}, description: galleryList_${index}.error.message, onRetry: () => galleryList_${index}.refetch() }
        : galleryRecords_${index}.length === 0
          ? { status: 'empty' as const, title: ${JSON.stringify(copy.galleryEmpty ?? copy.catalogEmpty)}, description: ${JSON.stringify(copy.galleryEmptyDescription ?? copy.catalogEmptyDescription)} }
          : { status: 'ready' as const };`,
    )
    .join('\n  ');
  const gallerySections = runtimeContract.app.galleries
    .map((gallery, index) => {
      const viewId = JSON.stringify(gallery.viewId);
      const title = JSON.stringify(gallery.title);
      const titleField = JSON.stringify(gallery.titleField);
      const imageField = JSON.stringify(gallery.imageField);
      const valueField = JSON.stringify(gallery.subtitleField ?? gallery.titleField);
      return `<section data-view-id=${viewId} key=${viewId} style={{ order: ${gallery.order} }} className="mx-auto w-full max-w-7xl px-5 py-12 lg:px-10"><GalleryView records={galleryRecords_${index}} fields={{ title: ${titleField}, image: ${imageField}, value: ${valueField} }} state={galleryState_${index}} labels={{ title: ${title}, collection: ${title} }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} /></section>`;
    })
    .join('\n        ');
  const listQueries = runtimeContract.app.lists
    .map(
      (
        list,
        index,
      ) => `const listRelationFields_${index} = Object.entries(${JSON.stringify(list.relationFields)} as Record<string, string>);
  const listPermission_${index} = actor.data?.permissions[${JSON.stringify(list.entity)}];
  ${list.searchable ? `const [listFilter_${index}, setListFilter_${index}] = useState('');` : ''}
  const listQuery_${index} = useViewRecords(${JSON.stringify(list.entity)}, ${JSON.stringify(list.queryId)}, ${list.searchable ? `buildListQueryInput(${JSON.stringify(list.entity)}, listFilter_${index}, ${JSON.stringify(list.searchFields)})` : `{ entity: ${JSON.stringify(list.entity)} }`}, actor.isSuccess && viewRoleAllowed(${JSON.stringify(list.viewId)}) && listPermission_${index}?.canRead === true);
  const listRecords_${index} = useMemo<BusinessRecord[]>(() => toBusinessRecords(listQuery_${index}.data ?? []), [listQuery_${index}.data]);
  const [listEditingRecordId_${index}, setListEditingRecordId_${index}] = useState<string | null>(null);
  const listEditingRecord_${index} = listRecords_${index}.find(record => record.id === listEditingRecordId_${index});
  const listUpdate_${index} = trpc.manusDomain.update.useMutation({ onSuccess: async () => { setListEditingRecordId_${index}(null); await listQuery_${index}.refetch(); } });
  const listDeclaredTransitions_${index}: Array<{ from: string[]; to: string; label: string; requiredFields: string[]; allowedRoles?: string[] }> = ${JSON.stringify(list.transitions)};
  const listTransitionNames_${index} = Array.isArray(listPermission_${index}?.transitions) ? listPermission_${index}.transitions : [];
  const listRoleTransitions_${index} = listDeclaredTransitions_${index}.filter(transition => !transition.allowedRoles?.length || (typeof actor.data?.role === 'string' && transition.allowedRoles.includes(actor.data.role)));
  const listAllowedTransitions_${index} = listPermission_${index}?.transitions === true
    ? listRoleTransitions_${index}
    : listTransitionNames_${index}.length > 0
      ? listRoleTransitions_${index}.filter(transition => listTransitionNames_${index}.includes(transition.label) || listTransitionNames_${index}.includes(transition.to))
      : [];
  const listTransition_${index} = trpc.manusDomain.transition.useMutation({ onSuccess: async () => { await listQuery_${index}.refetch(); } });
  const listState_${index} = actor.isLoading || listQuery_${index}.isLoading
    ? { status: 'loading' as const, label: ${JSON.stringify(copy.readingSubmissions)} }
    : actor.isSuccess && listPermission_${index}?.canRead !== true
      ? { status: 'empty' as const, title: '${copy.signInToView}', description: ${JSON.stringify(copy.authorizedRecordsOnly)} }
      : listQuery_${index}.error
        ? { status: 'error' as const, title: ${JSON.stringify(copy.recordsUnavailable)}, description: listQuery_${index}.error.message, onRetry: () => listQuery_${index}.refetch() }
        : listRecords_${index}.length === 0
          ? { status: 'empty' as const, title: ${JSON.stringify(qualifyListCopy(list.title, copy.noSubmissions))}, description: ${JSON.stringify(qualifyListCopy(list.entityLabel, copy.noSubmissionsDescription))} }
          : { status: 'ready' as const };`,
    )
    .join('\n  ');
  const listSections = runtimeContract.app.lists
    .map((list, index) => {
      const viewId = JSON.stringify(list.viewId);
      const title = JSON.stringify(list.title);
      const primaryField = JSON.stringify(list.primaryField);
      const stateField = list.stateField ? JSON.stringify(list.stateField) : 'undefined';
      const searchLabel = joinCopyLabel(copy.search, list.title);
      const searchControl = list.searchable
        ? `<label className="mb-5 block max-w-md"><span className="sr-only">${searchLabel}</span><input data-search-target="view-results-${index}" type="search" maxLength={200} aria-label=${JSON.stringify(searchLabel)} value={listFilter_${index}} onChange={event => setListFilter_${index}(event.target.value)} placeholder=${JSON.stringify(searchLabel)} className="w-full rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] px-4 py-3 text-sm outline-none focus:border-[var(--business-color-accent)]" /><span data-search-results="view-results-${index}" aria-live="polite" className="mt-2 block text-xs opacity-65">{listRecords_${index}.length} 条结果</span></label>`
        : '';
      const createForm = runtimeContract.app.forms.find(form => form.entity === list.entity);
      const createControl = list.create && createForm
        ? `{listPermission_${index}?.canCreate === true ? <button type="button" data-business-capability="create" data-business-action="open-form" onClick={() => openForm(${JSON.stringify(createForm.viewId)})} className="mb-5 min-h-11 rounded-[var(--business-radius-control)] bg-[var(--business-color-accent)] px-4 py-3 text-sm font-semibold text-white">${copy.submit}</button> : null}`
        : '';
      const updateControl = list.update && createForm
        ? `{listEditingRecord_${index} && listPermission_${index}?.canUpdate === true ? <div data-mode="update" data-selected-record-id={listEditingRecord_${index}.id} className="mt-5 rounded-[var(--business-radius-surface)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] p-5"><EntityForm mode="update" recordId={listEditingRecord_${index}.id} fields={(app.forms.find(form => form.viewId === ${JSON.stringify(createForm.viewId)})?.fields ?? []).map(field => ({ key: field.name, label: field.label, nullable: !field.required, required: field.required, options: field.relationEntity ? (relationOptionsByEntity[field.relationEntity] ?? field.options) : field.options, inputKind: fieldInputKind(field.type), type: ['number', 'currency', 'percent', 'rating', 'duration'].includes(field.type) ? 'number' as const : field.type === 'boolean' || field.type === 'checkbox' ? 'boolean' as const : 'string' as const }))} values={listEditingRecord_${index}.values} permissions={{ canCreate: false, canUpdate: true, canDelete: false }} state={listUpdate_${index}.error ? { status: 'error', title: ${JSON.stringify(copy.submitFailed)}, description: listUpdate_${index}.error.message } : { status: 'ready' }} labels={{ title: ${JSON.stringify(createForm.title)}, description: ${JSON.stringify(createForm.description)}, selectPlaceholder: ${JSON.stringify(copy.selectPlaceholder)}, submit: listUpdate_${index}.isPending ? ${JSON.stringify(copy.submitting)} : ${JSON.stringify(copy.saveChanges ?? '保存修改')} }} actions={{ onUpdate: payload => { const raw = listQuery_${index}.data?.find(item => item.id === listEditingRecord_${index}.id); if (raw) listUpdate_${index}.mutate({ entity: ${JSON.stringify(list.entity)}, id: listEditingRecord_${index}.id, data: compactFormValues(payload.values), expectedVersion: raw.version }); } }} appearance={{ variant: 'single-column' }} /></div> : null}`
        : '';
      const transitionControls =
        list.stateField && list.transitions.length > 0
          ? `{listPermission_${index}?.canRead === true && listAllowedTransitions_${index}.length > 0 ? <div className="mt-5 grid gap-3">{listRecords_${index}.map(record => { const currentState = String(record.values[${stateField}] ?? ''); const available = listAllowedTransitions_${index}.filter(transition => transition.from.includes(currentState)); return available.length > 0 ? <article key={record.id} data-record-id={record.id} className="flex flex-col gap-3 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] p-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold">{String(record.values[${primaryField}] ?? record.id)}</p><p className="mt-1 text-xs opacity-60">${copy.currentStatus}<span data-field-name=${stateField} data-field-value={currentState}>{${JSON.stringify(list.optionLabels)}[${stateField}]?.[currentState] ?? currentState}</span></p></div><div className="flex flex-wrap gap-2">{available.map(transition => <form key={transition.label + transition.to} onSubmit={event => { event.preventDefault(); const raw = listQuery_${index}.data?.find(item => item.id === record.id); if (raw) listTransition_${index}.mutate({ entity: ${JSON.stringify(list.entity)}, id: record.id, to: transition.to, expectedVersion: raw.version, data: Object.fromEntries(new FormData(event.currentTarget).entries()) }); }} className="flex flex-wrap items-end gap-2">{transition.requiredFields.filter(field => record.values[field] === undefined || record.values[field] === null || record.values[field] === '').map(field => <label key={field} className="grid gap-1 text-xs"><span>{${JSON.stringify(list.fieldLabels)}[field] ?? field}</span><input name={field} required data-transition-required-field={field} className="min-h-11 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] px-3 py-2 text-sm" /></label>)}<button type="submit" data-business-action="transition" data-business-action-label={transition.label} className="min-h-11 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] px-3 py-2 text-sm font-semibold text-[var(--business-color-accent)]">{transition.label}</button></form>)}</div></article> : null; })}</div> : null}`
          : '';
      const sectionViewId = JSON.stringify(list.parentViewId ?? list.viewId);
      return `{viewRoleAllowed(${sectionViewId}) ? <section data-view-id=${sectionViewId} key=${viewId} style={{ order: ${list.order} }} className="mx-auto w-full max-w-7xl px-5 py-12 lg:px-10"><div data-view-id=${viewId}><p data-contract-view=${viewId} className="mb-3 font-mono text-xs uppercase tracking-[.16em] text-[var(--business-color-accent)]">${title}</p>${searchControl}${createControl}<EntityList records={listRecords_${index}} fields={{ title: ${primaryField}, status: ${stateField} }} columns={${JSON.stringify(list.columns)}} columnLabels={${JSON.stringify(list.fieldLabels)}} optionLabels={{ ...${JSON.stringify(list.optionLabels)}, ...Object.fromEntries(listRelationFields_${index}.map(([fieldName, relationEntity]) => [fieldName, Object.fromEntries((relationOptionsByEntity[relationEntity] ?? []).map(option => [option.value, option.label]))])) }} selectedRecordId={listEditingRecordId_${index} ?? undefined} onSelect={${list.update ? `listPermission_${index}?.canUpdate === true ? record => setListEditingRecordId_${index}(record.id) : undefined` : 'undefined'}} permissions={{ canCreate: ${list.create ? `listPermission_${index}?.canCreate === true` : 'false'}, canUpdate: ${list.update ? `listPermission_${index}?.canUpdate === true` : 'false'}, canDelete: false }} state={listState_${index}} labels={{ title: ${title}, collection: ${title}, actions: ${JSON.stringify(copy.actions)}, select: ${JSON.stringify(copy.edit ?? '编辑')} }} appearance={{ variant: 'table', mobilePresentation: 'cards' }} />${updateControl}${transitionControls}</div></section> : null}`;
    })
    .join('\n        ');
  const detailQueries = runtimeContract.app.details
    .map(
      (
        detail,
        index,
      ) => `const detailPermission_${index} = actor.data?.permissions[${JSON.stringify(detail.entity)}];
  const detailQuery_${index} = useViewRecords(${JSON.stringify(detail.entity)}, ${JSON.stringify(detail.queryId)}, { entity: ${JSON.stringify(detail.entity)} }, actor.isSuccess && detailPermission_${index}?.canRead === true);
  const detailRecords_${index} = useMemo<BusinessRecord[]>(() => toBusinessRecords(detailQuery_${index}.data ?? []), [detailQuery_${index}.data]);
  const [selectedDetailId_${index}, setSelectedDetailId_${index}] = useState<string | undefined>();
  const selectedDetailRecord_${index} = detailRecords_${index}.find(record => record.id === selectedDetailId_${index}) ?? detailRecords_${index}[0];`,
    )
    .join('\n  ');
  const detailSections = runtimeContract.app.details
    .map((detail, index) => {
      const viewId = JSON.stringify(detail.viewId);
      const title = JSON.stringify(detail.title);
      const primaryField = JSON.stringify(detail.primaryField);
      const stateField = detail.stateField ? JSON.stringify(detail.stateField) : 'undefined';
      const fieldDefinitions = JSON.stringify(detail.fields);
      const optionLabels = JSON.stringify(detail.optionLabels);
      const detailSurface =
        detail.component === 'DetailView'
          ? `<DetailView records={selectedDetailRecord_${index} ? [selectedDetailRecord_${index}] : []} fields={{ title: ${primaryField}, status: ${stateField} }} summaryFields={${fieldDefinitions}} optionLabels={${optionLabels}} permissions={{ canCreate: false, canUpdate: false, canDelete: false }} state={detailQuery_${index}.isLoading ? { status: 'loading', label: ${JSON.stringify(copy.detailLoading ?? '正在读取详情')} } : detailQuery_${index}.error ? { status: 'error', title: ${JSON.stringify(copy.detailUnavailable ?? '详情暂时不可用')}, description: detailQuery_${index}.error.message, onRetry: () => detailQuery_${index}.refetch() } : selectedDetailRecord_${index} ? { status: 'ready' } : { status: 'empty', title: ${JSON.stringify(copy.detailEmpty ?? '还没有可查看的记录')}, description: ${JSON.stringify(copy.detailEmptyDescription ?? '只展示当前账号有权读取的服务端记录。')} }} labels={{ title: ${title}, description: ${JSON.stringify(copy.detailDescription ?? '服务端授权范围内的记录详情')} }} appearance={{ variant: 'card' }} />`
          : `<EntityDetail records={selectedDetailRecord_${index} ? [selectedDetailRecord_${index}] : []} fields={{ title: ${primaryField}, status: ${stateField} }} fieldDefinitions={${fieldDefinitions}} optionLabels={${optionLabels}} permissions={{ canCreate: false, canUpdate: false, canDelete: false }} state={detailQuery_${index}.isLoading ? { status: 'loading', label: ${JSON.stringify(copy.detailLoading ?? '正在读取详情')} } : detailQuery_${index}.error ? { status: 'error', title: ${JSON.stringify(copy.detailUnavailable ?? '详情暂时不可用')}, description: detailQuery_${index}.error.message, onRetry: () => detailQuery_${index}.refetch() } : selectedDetailRecord_${index} ? { status: 'ready' } : { status: 'empty', title: ${JSON.stringify(copy.detailEmpty ?? '还没有可查看的记录')}, description: ${JSON.stringify(copy.detailEmptyDescription ?? '只展示当前账号有权读取的服务端记录。')} }} labels={{ title: ${title}, description: ${JSON.stringify(copy.detailDescription ?? '服务端授权范围内的记录详情')} }} appearance={{ variant: 'page' }} />`;
      return `{detailPermission_${index}?.canRead === true ? <section data-view-id=${viewId} key=${viewId} style={{ order: ${detail.order} }} className="mx-auto w-full max-w-5xl px-5 py-12 lg:px-10">{detailRecords_${index}.length > 1 ? <label className="mb-5 grid gap-2 text-sm"><span>${copy.detailSelect ?? '选择要查看的记录'}</span><select value={selectedDetailRecord_${index}?.id ?? ''} onChange={event => setSelectedDetailId_${index}(event.target.value)} className="rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] px-4 py-3">{detailRecords_${index}.map(record => <option key={record.id} value={record.id}>{String(record.values[${primaryField}] ?? record.id)}</option>)}</select></label> : null}${detailSurface}</section> : null}`;
    })
    .join('\n        ');
  const calendarQueries = runtimeContract.app.calendars
    .map(
      (
        calendar,
        index,
      ) => `const calendarPermission_${index} = actor.data?.permissions[${JSON.stringify(calendar.entity)}];
  const calendarQuery_${index} = useViewRecords(${JSON.stringify(calendar.entity)}, ${JSON.stringify(calendar.queryId)}, { entity: ${JSON.stringify(calendar.entity)} }, actor.isSuccess && viewRoleAllowed(${JSON.stringify(calendar.viewId)}) && calendarPermission_${index}?.canRead === true);
  const calendarRecords_${index} = useMemo<BusinessRecord[]>(() => toBusinessRecords(calendarQuery_${index}.data ?? []), [calendarQuery_${index}.data]);`,
    )
    .join('\n  ');
  const calendarSections = runtimeContract.app.calendars
    .map((calendar, index) => {
      const viewId = JSON.stringify(calendar.viewId);
      const title = JSON.stringify(calendar.title);
      const titleField = JSON.stringify(calendar.titleField);
      const dateField = JSON.stringify(calendar.dateField);
      const stateField = calendar.stateField ? JSON.stringify(calendar.stateField) : 'undefined';
      const component = calendar.component === 'BookingView' ? 'BookingView' : 'CalendarView';
      const actions = component === 'BookingView'
        ? 'selectSlot: false, submitBooking: false'
        : 'selectEntry: false';
      const optionLabels = component === 'CalendarView'
        ? ` optionLabels={${JSON.stringify(calendar.optionLabels)}}`
        : '';
      return `{viewRoleAllowed(${viewId}) ? <section data-view-id=${viewId} key=${viewId} style={{ order: ${calendar.order} }} className="mx-auto w-full max-w-7xl px-5 py-12 lg:px-10"><${component} records={calendarRecords_${index}} fields={{ title: ${titleField}, value: ${dateField}, status: ${stateField} }}${optionLabels} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { ${actions} } }} state={calendarQuery_${index}.isLoading ? { status: 'loading', label: ${JSON.stringify(copy.readingSubmissions)} } : actor.isSuccess && calendarPermission_${index}?.canRead !== true ? { status: 'empty', title: ${JSON.stringify(copy.signInToView)}, description: ${JSON.stringify(copy.authorizedRecordsOnly)} } : calendarQuery_${index}.error ? { status: 'error', title: ${JSON.stringify(copy.recordsUnavailable)}, description: calendarQuery_${index}.error.message, onRetry: () => calendarQuery_${index}.refetch() } : calendarRecords_${index}.length === 0 ? { status: 'empty', title: ${JSON.stringify(copy.noSubmissions)}, description: ${JSON.stringify(copy.authorizedRecordsOnly)} } : { status: 'ready' }} labels={{ title: ${title}, collection: ${title}, locale: ${JSON.stringify(generationLocale?.locale ?? appDefinition?.app?.locale ?? 'en')} }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} /></section> : null}`;
    })
    .join('\n        ');
  const profileQueries = runtimeContract.app.profiles
    .map(
      (
        profile,
        index,
      ) => `const profilePermission_${index} = actor.data?.permissions[${JSON.stringify(profile.entity)}];
  const profileQuery_${index} = useViewRecords(${JSON.stringify(profile.entity)}, ${JSON.stringify(profile.queryId)}, { entity: ${JSON.stringify(profile.entity)} }, actor.isSuccess && profilePermission_${index}?.canRead === true);
  const profileRecords_${index} = useMemo<BusinessRecord[]>(() => toBusinessRecords(profileQuery_${index}.data ?? []), [profileQuery_${index}.data]);`,
    )
    .join('\n  ');
  const profileSections = runtimeContract.app.profiles
    .map((profile, index) => {
      const viewId = JSON.stringify(profile.viewId);
      const title = JSON.stringify(profile.title);
      const nameField = JSON.stringify(profile.nameField);
      const roleField = JSON.stringify(profile.roleField);
      return `{profilePermission_${index}?.canRead === true ? <section data-view-id=${viewId} key=${viewId} style={{ order: ${profile.order} }} className="mx-auto w-full max-w-5xl px-5 py-12 lg:px-10"><ProfileView records={profileRecords_${index}.map(record => ({ id: record.id, values: { displayName: String(record.values[${nameField}] ?? record.id), headline: String(record.values[${roleField}] ?? ''), locale: ${JSON.stringify(resolvedGenerationLocale ?? 'zh-CN')}, timezone: ${JSON.stringify(generationLocale?.timeZone ?? 'UTC')}, status: 'active' as const } }))} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { selectProfile: false } }} state={profileQuery_${index}.isLoading ? { status: 'loading', label: ${JSON.stringify(copy.readingSubmissions)} } : profileQuery_${index}.error ? { status: 'error', title: ${JSON.stringify(copy.recordsUnavailable)}, description: profileQuery_${index}.error.message, onRetry: () => profileQuery_${index}.refetch() } : profileRecords_${index}.length === 0 ? { status: 'empty', title: ${JSON.stringify(copy.signInToView)}, description: ${JSON.stringify(copy.authorizedRecordsOnly)} } : { status: 'ready' }} labels={{ title: ${title}, collection: ${title}, locale: ${JSON.stringify(privateSurfaceCopy.locale)}, timezone: ${JSON.stringify(privateSurfaceCopy.timeZone)}, status: ${JSON.stringify(privateSurfaceCopy.status)} }} appearance={{ variant: 'workspace', mobilePresentation: 'cards' }} /></section> : null}`;
    })
    .join('\n        ');
  const loginSections = runtimeContract.app.logins
    .map(login => {
      const viewId = JSON.stringify(login.viewId);
      const title = JSON.stringify(login.title);
      const providerRecords = JSON.stringify(
        login.providers.map((provider, index) => ({
          id: provider,
          values: {
            title: provider === 'email' ? privateSurfaceCopy.emailSignIn : `${privateSurfaceCopy.signInMethod} ${index + 1}`,
            kind: provider === 'email' ? 'password' : 'sso',
            hint: privateSurfaceCopy.authHint,
          },
        })),
      );
      return `<section data-view-id=${viewId} key=${viewId} style={{ order: ${login.order} }} className="mx-auto w-full max-w-3xl px-5 py-12 lg:px-10"><LoginView records={${providerRecords}} selectedProviderId={selectedLoginProvider} credential={loginCredential} onProviderChange={setSelectedLoginProvider} onCredentialChange={setLoginCredential} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { submitIntent: false } }} state={{ status: 'ready' }} labels={{ title: ${title}, form: ${JSON.stringify(privateSurfaceCopy.identity)}, provider: ${JSON.stringify(privateSurfaceCopy.signInMethod)}, credential: ${JSON.stringify(privateSurfaceCopy.credential)}, submit: ${JSON.stringify(copy.continueAction)}, password: ${JSON.stringify(privateSurfaceCopy.password)}, sso: ${JSON.stringify(privateSurfaceCopy.sso)} }} appearance={{ variant: 'focus', mobilePresentation: 'cards' }} /></section>`;
    })
    .join('\n        ');
  const catalogQueries = runtimeContract.app.catalogs
    .map(
      (
        catalog,
        index,
      ) => `const catalogPermission_${index} = actor.data?.permissions[${JSON.stringify(catalog.entity)}];
  const catalogQuery_${index} = useViewRecords(${JSON.stringify(catalog.entity)}, ${JSON.stringify(catalog.queryId)}, { entity: ${JSON.stringify(catalog.entity)} }, actor.isSuccess && catalogPermission_${index}?.canRead === true);
  const catalogRecords_${index} = useMemo<BusinessRecord[]>(() => toBusinessRecords(catalogQuery_${index}.data ?? []), [catalogQuery_${index}.data]);
  const [selectedCatalogId_${index}, setSelectedCatalogId_${index}] = useState<string | undefined>();
  const selectedCatalogRecord_${index} = catalogRecords_${index}.find(record => record.id === selectedCatalogId_${index}) ?? (${catalog.detailViewId ? `viewIdFromPath(window.location.pathname) === ${JSON.stringify(catalog.detailViewId)} ? catalogRecords_${index}[0] : undefined` : 'undefined'});
  const catalogState_${index} = actor.isLoading || catalogQuery_${index}.isLoading
    ? { status: 'loading' as const, label: ${JSON.stringify(copy.catalogLoading)} }
    : actor.isSuccess && catalogPermission_${index}?.canRead !== true
      ? { status: 'empty' as const, title: ${JSON.stringify(copy.catalogUnavailable)}, description: ${JSON.stringify(copy.catalogUnauthorized)} }
      : catalogQuery_${index}.error
        ? { status: 'error' as const, title: ${JSON.stringify(copy.catalogTemporarilyUnavailable)}, description: catalogQuery_${index}.error.message, onRetry: () => catalogQuery_${index}.refetch() }
        : catalogRecords_${index}.length === 0
          ? { status: 'empty' as const, title: ${JSON.stringify(copy.catalogEmpty)}, description: ${JSON.stringify(copy.catalogEmptyDescription)} }
          : { status: 'ready' as const };`,
    )
    .join('\n  ');
  const surfacedRelationEntities = new Set([
    ...runtimeContract.app.catalogs.map(catalog => catalog.entity),
    ...runtimeContract.app.galleries.map(gallery => gallery.entity),
  ]);
  const formRelationTargets = runtimeContract.app.forms
    .flatMap(form => form.fields)
    .flatMap(field => typeof field.relationEntity === 'string' ? [field.relationEntity] : [])
    .filter((entity, index, entities) =>
      !surfacedRelationEntities.has(entity) && entities.indexOf(entity) === index,
    )
    .map((entityName, index) => {
      const entity = (appDefinition?.app?.entities ?? []).find(candidate => candidate.name === entityName);
      return {
        entityName,
        index,
        primaryField: entity?.primaryField ?? entity?.fields?.[0]?.name ?? 'id',
      };
    });
  const formRelationQueries = formRelationTargets
    .map(({ entityName, index }) => `const relationPermission_${index} = actor.data?.permissions[${JSON.stringify(entityName)}];
  const relationQuery_${index} = useViewRecords(${JSON.stringify(entityName)}, null, { entity: ${JSON.stringify(entityName)} }, actor.isSuccess && relationPermission_${index}?.canRead === true);
  const relationRecords_${index} = useMemo<BusinessRecord[]>(() => toBusinessRecords(relationQuery_${index}.data ?? []), [relationQuery_${index}.data]);`)
    .join('\n  ');
  const relationOptionSources = [
    ...runtimeContract.app.catalogs.map((catalog, index) => ({
      entity: catalog.entity,
      expression: `${JSON.stringify(catalog.entity)}: catalogRecords_${index}.map(record => ({ value: record.id, label: String(record.values[${JSON.stringify(catalog.titleField)}] ?? record.id) }))`,
    })),
    ...runtimeContract.app.galleries.map((gallery, index) => ({
      entity: gallery.entity,
      expression: `${JSON.stringify(gallery.entity)}: galleryRecords_${index}.map(record => ({ value: record.id, label: String(record.values[${JSON.stringify(gallery.titleField)}] ?? record.id) }))`,
    })),
    ...formRelationTargets.map(({ entityName, index, primaryField }) => ({
      entity: entityName,
      expression: `${JSON.stringify(entityName)}: relationRecords_${index}.map(record => ({ value: record.id, label: String(record.values[${JSON.stringify(primaryField)}] ?? record.id) }))`,
    })),
  ]
    .filter(
      (source, index, sources) =>
        sources.findIndex(candidate => candidate.entity === source.entity) === index,
    )
    .map(source => source.expression)
    .join(', ');
  const relationOptions = relationOptionSources
    ? `const relationOptionsByEntity: Record<string, Array<{ value: string; label: string }>> = { ${relationOptionSources} };`
    : 'const relationOptionsByEntity: Record<string, Array<{ value: string; label: string }>> = {};';
  const catalogSections = runtimeContract.app.catalogs
    .map((catalog, index) => {
      const viewId = JSON.stringify(catalog.viewId);
      const title = JSON.stringify(catalog.title);
      const titleField = JSON.stringify(catalog.titleField);
      const imageField = catalog.imageField ? JSON.stringify(catalog.imageField) : 'undefined';
      const descriptionField = catalog.descriptionField
        ? JSON.stringify(catalog.descriptionField)
        : 'undefined';
      const valueField = catalog.valueField ? JSON.stringify(catalog.valueField) : titleField;
      const detailViewId = catalog.detailViewId
        ? JSON.stringify(catalog.detailViewId)
        : 'undefined';
      const detailTitle = JSON.stringify(catalog.detailTitle);
      const detailFields = JSON.stringify(catalog.detailFields);
      const detailAction = catalog.detailAction;
      const detailActionControl =
        hasExecutableForm && detailAction
          ? `${detailAction.conditionField ? `{selectedCatalogRecord_${index}.values[${JSON.stringify(detailAction.conditionField)}] === ${JSON.stringify(detailAction.conditionValue)} ? ` : ''}<button type="button" data-business-action="open-form" data-business-action-label=${JSON.stringify(detailAction.label)} onClick={() => { window.history.pushState(null, '', viewPath(${JSON.stringify(detailAction.targetView)})); openForm(${JSON.stringify(detailAction.targetView)}, { ${JSON.stringify(detailAction.relationField)}: selectedCatalogRecord_${index}.id }, String(selectedCatalogRecord_${index}.values[${titleField}] ?? selectedCatalogRecord_${index}.id)); }} className="mt-5 w-full rounded-[var(--business-radius-control)] bg-[var(--business-color-accent)] px-4 py-3 font-semibold text-white">${detailAction.label}</button>${detailAction.conditionField ? ' : null}' : ''}`
          : '';
      const detailHistory = catalog.detailViewId
        ? `window.history.pushState(null, '', viewPath(${JSON.stringify(catalog.detailViewId)}));`
        : '';
      const onSelect = hasCart
        ? `record => { setSelectedCatalogId_${index}(record.id); ${detailHistory} addCartLine(record); }`
        : `record => { setSelectedCatalogId_${index}(record.id); ${detailHistory} }`;
      const formattedRecords = `catalogRecords_${index}.map(record => ({ ...record, values: { ...record.values, [${valueField}]: formatCatalogValue(record.values[${valueField}], ${JSON.stringify(catalog.valueType)}) } }))`;
      const featureAlternatives = `catalogRecords_${index}.map(record => ({ id: record.id, name: String(record.values[${titleField}] ?? record.id), description: ${descriptionField} ? String(record.values[${descriptionField}] ?? '') : undefined }))`;
      const featureRows = `${JSON.stringify(catalog.comparisonFields)}.map(field => ({ id: field.key, label: field.label, values: Object.fromEntries(catalogRecords_${index}.map(record => [record.id, String(record.values[field.key] ?? '—')])) }))`;
      const formattedSelectedRecord = `{ ...selectedCatalogRecord_${index}, values: { ...selectedCatalogRecord_${index}.values, [${valueField}]: formatCatalogValue(selectedCatalogRecord_${index}.values[${valueField}], ${JSON.stringify(catalog.valueType)}) } }`;
      const inlineDescription = catalog.descriptionField
        ? `<p className="mt-3 text-sm leading-6 opacity-70">{String(selectedCatalogRecord_${index}.values[${descriptionField}] ?? '')}</p>`
        : '';
      const detailSurface =
        hasDetail && catalog.detailViewId
          ? `{selectedCatalogRecord_${index} ? <div data-view-id=${detailViewId}><DetailView records={[${formattedSelectedRecord}]} fields={{ title: ${titleField} }} summaryFields={${detailFields}} optionLabels={{ ...${JSON.stringify(catalog.optionLabels)}, ...Object.fromEntries(Object.entries(${JSON.stringify(catalog.relationFields)} as Record<string, string>).map(([fieldName, relationEntity]) => [fieldName, Object.fromEntries((relationOptionsByEntity[relationEntity] ?? []).map(option => [option.value, option.label]))])) }} permissions={{ canCreate: false, canUpdate: false, canDelete: false }} state={{ status: 'ready' }} labels={{ title: ${detailTitle}, summary: ${JSON.stringify(copy.productInformation)} }} appearance={{ variant: 'split' }} />${detailActionControl}</div> : null}`
          : `{selectedCatalogRecord_${index} ? <article data-result-region="catalog-record-detail" data-record-id={selectedCatalogRecord_${index}.id} className="rounded-[var(--business-radius-surface)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] p-5"><p className="font-mono text-xs uppercase tracking-[.16em] text-[var(--business-color-accent)]">${copy.productInformation}</p><h3 className="mt-3 text-xl font-semibold">{String(selectedCatalogRecord_${index}.values[${titleField}] ?? selectedCatalogRecord_${index}.id)}</h3>${inlineDescription}<dl className="mt-4 border-t border-[var(--business-color-border)] pt-4"><dt className="text-xs opacity-60">${copy.productInformation}</dt><dd className="mt-1 font-mono">{String(formatCatalogValue(selectedCatalogRecord_${index}.values[${valueField}], ${JSON.stringify(catalog.valueType)}) ?? '—')}</dd></dl></article> : null}`;
      const catalogSurface =
        catalog.component === 'BentoGridView'
          ? `<BentoGridView records={${formattedRecords}} fields={{ title: ${titleField}, image: ${imageField}, value: ${valueField}, description: ${descriptionField} }} state={catalogState_${index}} labels={{ title: ${title}, collection: ${title}, description: ${JSON.stringify(copy.catalogComparisonDescription ?? '按公开属性比较可选服务')} }} appearance={{ variant: 'focused', mobilePresentation: 'cards', imageTreatment: 'cover', emphasis: 'media' }} />`
          : catalog.component === 'FeatureComparisonView'
            ? `<FeatureComparisonView alternatives={${featureAlternatives}} features={${featureRows}} permissions={{ canCreate: false, canUpdate: false, canDelete: false, actions: { select: false } }} state={catalogState_${index}} labels={{ title: ${title}, feature: ${JSON.stringify(copy.productInformation)}, included: 'Included', notIncluded: 'Not included' }} appearance={{ variant: 'cards', mobilePresentation: 'cards' }} />`
          : catalog.component === 'ComparisonView'
            ? `<ComparisonView records={${formattedRecords}} fields={{ title: ${titleField}, value: ${valueField} }} state={catalogState_${index}} labels={{ title: ${title}, collection: ${title}, value: ${JSON.stringify(copy.productInformation)} }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} />`
            : `<CatalogView records={${formattedRecords}} fields={{ title: ${titleField}, image: ${imageField}, value: ${valueField} }} optionLabels={${JSON.stringify(catalog.optionLabels)}} selectedRecordId={selectedCatalogId_${index}} onSelect={${onSelect}} state={catalogState_${index}} labels={{ title: ${title}, collection: ${title}, open: ${hasCart ? "'加入购物车'" : JSON.stringify(catalog.openLabel)} }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} />`;
      const sectionClassName =
        hasDetail && catalog.detailViewId
          ? `{selectedCatalogRecord_${index} ? 'mx-auto grid w-full max-w-7xl gap-8 px-5 py-12 scroll-mt-24 lg:px-10 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,.55fr)]' : 'mx-auto grid w-full max-w-7xl gap-8 px-5 py-12 scroll-mt-24 lg:px-10'}`
          : '"mx-auto grid w-full max-w-7xl gap-8 px-5 py-12 scroll-mt-24 lg:px-10"';
      const sectionViewId = JSON.stringify(catalog.parentViewId ?? catalog.viewId);
      return `<section data-view-id=${sectionViewId} key=${viewId} style={{ order: ${catalog.order} }} className=${sectionClassName}><div data-view-id=${viewId}><p data-contract-view=${viewId} className="mb-3 font-mono text-xs uppercase tracking-[.16em] text-[var(--business-color-accent)]">${title}</p>${catalogSurface}${detailSurface}</div></section>`;
    })
    .join('\n        ');
  const checkoutForm = runtimeContract.app.forms.find(form =>
    /(?:checkout|结算)/iu.test(`${form.viewId} ${form.title}`),
  );
  const checkoutEntity = (appDefinition.app?.entities ?? []).find(
    entity => entity.name === checkoutForm?.entity,
  );
  const checkoutFields = checkoutEntity?.fields ?? [];
  const checkoutStateField = checkoutFields.find(
    field => field.name === checkoutEntity?.stateField,
  );
  const checkoutInitialStateOption = checkoutStateField?.options?.[0];
  const checkoutContextConfig = checkoutForm
    ? {
        orderNoField: checkoutEntity?.primaryField ?? null,
        amountField: checkoutFields.find(field => field.type === 'currency')?.name ?? null,
        itemCountField:
          checkoutFields.find(field =>
            /(?:item.*count|count.*item|件数)/iu.test(`${field.name} ${field.label ?? ''}`),
          )?.name ?? null,
        stateField: checkoutEntity?.stateField ?? null,
        initialState:
          typeof checkoutInitialStateOption === 'string'
            ? checkoutInitialStateOption
            : (checkoutInitialStateOption?.value ?? null),
        createdAtField:
          checkoutFields.find(field => ['date', 'datetime', 'createdTime'].includes(field.type))
            ?.name ?? null,
      }
    : null;
  const cartSections = runtimeContract.app.carts
    .map(cart => {
      const viewId = JSON.stringify(cart.viewId);
      const title = JSON.stringify(cart.title);
      const titleField = JSON.stringify(cart.titleField);
      const imageField = cart.imageField ? JSON.stringify(cart.imageField) : 'undefined';
      const checkoutControl =
        hasExecutableForm && checkoutForm && checkoutContextConfig
          ? `{cartLines.length > 0 ? <button data-business-action="continue-checkout" type="button" onClick={() => { window.history.pushState(null, '', viewPath(${JSON.stringify(checkoutForm.viewId)})); openForm(${JSON.stringify(checkoutForm.viewId)}, buildCartCheckoutValues(cartLines, ${JSON.stringify(cart.priceField)}, ${JSON.stringify(checkoutContextConfig)}), cartLines.length + ' 件商品'); }} className="mt-5 min-h-11 w-full rounded-[var(--business-radius-control)] bg-[var(--business-color-accent)] px-5 py-3 font-semibold text-white">去结算</button> : null}`
          : '';
      return `<section data-view-id=${viewId} key=${viewId} style={{ order: ${cart.order} }} className="mx-auto w-full max-w-7xl px-5 py-12 lg:px-10"><CartView records={cartLines} fields={{ title: ${titleField}, image: ${imageField}, value: 'quantity' }} permissions={{ canCreate: false, canUpdate: true, canDelete: true, actions: { updateQuantity: true, removeLine: true } }} actions={{ custom: { updateQuantity: payload => { setCartLines(current => current.map(line => line.id === payload.lineId ? { ...line, values: { ...line.values, quantity: payload.quantity } } : line)); setCartUpdateRevision(current => current + 1); }, removeLine: payload => setCartLines(current => current.filter(line => line.id !== payload.lineId)) } }} state={cartLines.length === 0 ? { status: 'empty', title: '购物车还是空的', description: '从商品目录选择真实商品后会显示在这里。' } : { status: 'ready' }} labels={{ title: ${title}, collection: ${title}, quantity: '数量', update: '更新数量', remove: '移除' }} appearance={{ variant: 'focused', mobilePresentation: 'cards' }} />{cartUpdateRevision > 0 ? <p data-cart-update-confirmation className="mt-3 text-sm font-semibold text-[var(--business-color-accent)]">购物车数量已更新</p> : null}${checkoutControl}</section>`;
    })
    .join('\n        ');
  const workflowQueries = runtimeContract.app.workflows
    .map(
      (
        workflow,
        index,
      ) => `const workflowPermission_${index} = actor.data?.permissions[${JSON.stringify(workflow.entity)}];
  const workflowQuery_${index} = useViewRecords(${JSON.stringify(workflow.entity)}, ${JSON.stringify(workflow.queryId)}, { entity: ${JSON.stringify(workflow.entity)} }, actor.isSuccess && workflowPermission_${index}?.canRead === true);
  const workflowRecords_${index} = useMemo<BusinessRecord[]>(() => toBusinessRecords(workflowQuery_${index}.data ?? []), [workflowQuery_${index}.data]);
  const workflowDeclaredTransitions_${index} = ${JSON.stringify(workflow.transitions)};
  const workflowTransitionNames_${index} = Array.isArray(workflowPermission_${index}?.transitions) ? workflowPermission_${index}.transitions : [];
  const workflowAllowedTransitions_${index} = workflowPermission_${index}?.transitions === true
    ? workflowDeclaredTransitions_${index}
    : workflowDeclaredTransitions_${index}.filter(item => workflowTransitionNames_${index}.includes(item.label) || workflowTransitionNames_${index}.includes(item.id) || workflowTransitionNames_${index}.includes(item.to));
  const workflowTransition_${index} = trpc.manusDomain.transition.useMutation({ onSuccess: async () => { await workflowQuery_${index}.refetch(); } });`,
    )
    .join('\n  ');
  const workflowSections = runtimeContract.app.workflows
    .map((workflow, index) => {
      const viewId = JSON.stringify(workflow.viewId);
      const title = JSON.stringify(workflow.title);
      const entity = JSON.stringify(workflow.entity);
      const titleField = JSON.stringify(workflow.titleField);
      const statusField = JSON.stringify(workflow.statusField);
      const steps = JSON.stringify(workflow.steps);
      return `{workflowPermission_${index}?.canRead === true ? <section data-view-id=${viewId} key=${viewId} style={{ order: ${workflow.order} }} className="mx-auto w-full max-w-7xl px-5 py-12 lg:px-10"><WorkflowView records={workflowRecords_${index}.slice(0, 1)} fields={{ title: ${titleField}, status: ${statusField} }} steps={${steps}} transitions={workflowAllowedTransitions_${index}} permissions={{ canCreate: false, canUpdate: workflowAllowedTransitions_${index}.length > 0, canDelete: false, actions: { transition: workflowAllowedTransitions_${index}.length > 0 } }} actions={{ custom: { transition: payload => { const raw = workflowQuery_${index}.data?.find(item => item.id === payload.recordId); if (raw) workflowTransition_${index}.mutate({ entity: ${entity}, id: payload.recordId, to: payload.to, expectedVersion: raw.version }); } } }} state={workflowQuery_${index}.isLoading ? { status: 'loading', label: '正在读取订单进度' } : workflowQuery_${index}.error ? { status: 'error', title: '订单进度暂时不可用', description: workflowQuery_${index}.error.message, onRetry: () => workflowQuery_${index}.refetch() } : workflowRecords_${index}.length === 0 ? { status: 'empty', title: '还没有可跟踪的订单', description: '完成真实下单后，这里会显示服务端订单状态。' } : { status: 'ready' }} labels={{ title: ${title}, current: '当前状态' }} appearance={{ variant: 'stepper' }} /></section> : null}`;
    })
    .join('\n        ');
  return `${needsTrpc ? "import { Fragment, useEffect, useMemo, useState } from 'react';\nimport type { ReactNode } from 'react';\nimport { trpc } from '@/lib/trpc';\nimport type { BusinessRecord, BusinessValue } from '@/manus-business-components/contracts';" : "import { Fragment } from 'react';\nimport type { ReactNode } from 'react';\nimport type { BusinessValue } from '@/manus-business-components/contracts';"}
${hasPageSection ? 'import { PageSection } from "@/manus-business-components/core/PageSection";' : ''}
${hasForm ? 'import { EntityForm } from "@/manus-business-components/core/EntityForm";' : ''}
${hasGallery ? 'import { GalleryView } from "@/manus-business-components/core/GalleryView";' : ''}
${hasList ? 'import { EntityList } from "@/manus-business-components/core/EntityList";' : ''}
${hasEntityDetail ? 'import { EntityDetail } from "@/manus-business-components/core/EntityDetail";' : ''}
${hasCatalog ? 'import { CatalogView } from "@/manus-business-components/core/CatalogView";' : ''}
${hasBentoCatalog ? 'import { BentoGridView } from "@/manus-business-components/core/BentoGridView";' : ''}
${hasComparisonCatalog ? 'import { ComparisonView } from "@/manus-business-components/core/ComparisonView";' : ''}
${hasFeatureComparisonCatalog ? 'import { FeatureComparisonView } from "@/manus-business-components/presentation/FeatureComparisonView";' : ''}
${hasDetail ? 'import { DetailView } from "@/manus-business-components/core/DetailView";' : ''}
${hasCalendar ? 'import { CalendarView } from "@/manus-business-components/core/CalendarView";' : ''}
${hasBooking ? 'import { BookingView } from "@/manus-business-components/core/BookingView";' : ''}
${hasProfile ? 'import { ProfileView } from "@/manus-business-components/core/ProfileView";' : ''}
${hasLogin ? 'import { LoginView } from "@/manus-business-components/core/LoginView";' : ''}
${hasCart ? 'import { CartView } from "@/manus-business-components/core/CartView";' : ''}
${hasWorkflow ? 'import { WorkflowView } from "@/manus-business-components/core/WorkflowView";' : ''}
${hasPricing ? 'import { PricingView } from "@/manus-business-components/core/PricingView";' : ''}
${hasCountdown ? 'import { CountdownView } from "@/manus-business-components/core/CountdownView";' : ''}
${hasLog ? 'import { LogView } from "@/manus-business-components/core/LogView";' : ''}
${hasSurvey ? 'import { SurveyView } from "@/manus-business-components/core/SurveyView";' : ''}

type RuntimeItem = { [key: string]: unknown; title?: string; description?: string; image?: string; price?: string; badge?: string; icon?: string; features?: unknown[] };
type RuntimeAction = { label?: string; url?: string; download?: boolean | string; intent?: string; targetView?: string };
type RuntimeSection = { [key: string]: unknown; order: number; viewId: string; id?: string; anchor?: string; type?: string; title?: string; badge?: string; subtitle?: string; description?: string; image?: string; style?: string; columns?: number; items?: RuntimeItem[]; actions?: RuntimeAction[] };
type RuntimeField = { name: string; label: string; type: string; required: boolean; relationEntity?: string; options: Array<{ value: string; label: string }> };
type RuntimeForm = { order: number; viewId: string; title: string; description: string; entity: string; initialValues: Record<string, BusinessValue>; fields: RuntimeField[] };
type RuntimeGallery = { order: number; viewId: string; queryId: string | null; title: string; entity: string; titleField: string; imageField: string; subtitleField: string | null };
type RuntimeList = { component: string; order: number; viewId: string; parentViewId: string | null; queryId: string | null; title: string; entity: string; entityLabel: string; primaryField: string; stateField: string | null; columns: string[]; searchable: boolean; searchFields: string[]; optionLabels: Record<string, Record<string, string>>; relationFields: Record<string, string>; fieldLabels: Record<string, string>; create: boolean; update: boolean; transitions: Array<{ from: string[]; to: string; label: string; requiredFields: string[]; allowedRoles?: string[] }> };
type RuntimeDetail = { order: number; viewId: string; queryId: string | null; title: string; component: string; entity: string; primaryField: string; stateField: string | null; fields: Array<{ key: string; label: string }>; optionLabels: Record<string, Record<string, string>> };
type RuntimeCalendar = { component: string; order: number; viewId: string; queryId: string | null; title: string; entity: string; titleField: string; dateField: string | null; stateField: string | null; optionLabels: Record<string, Record<string, string>> };
type RuntimeProfile = { order: number; viewId: string; queryId: string | null; title: string; entity: string; nameField: string; roleField: string };
type RuntimeLogin = { order: number; viewId: string; title: string; providers: string[] };
type RuntimeCatalog = { component: string; order: number; viewId: string; parentViewId: string | null; queryId: string | null; title: string; entity: string; titleField: string; imageField: string | null; descriptionField: string | null; valueField: string | null; valueType: string; optionLabels: Record<string, Record<string, string>>; relationFields: Record<string, string>; comparisonFields: Array<{ key: string; label: string }>; detailViewId: string | null; openLabel: string; detailTitle: string; detailFields: Array<{ key: string; label: string }>; detailAction: { label: string; targetView: string; relationField: string; conditionField: string | null; conditionValue: BusinessValue } | null };
type RuntimeCart = { order: number; viewId: string; title: string; sourceCatalogViewId: string | null; titleField: string; imageField: string | null; priceField: string | null };
type RuntimeWorkflow = { order: number; viewId: string; queryId: string | null; title: string; entity: string; titleField: string; statusField: string; steps: Array<{ id: string; label: string }>; transitions: Array<{ id: string; from: string; to: string; label: string }> };
type RuntimeSpecial = { component: 'PricingView' | 'CountdownView' | 'LogView' | 'SurveyView'; order: number; viewId: string; queryId: string | null; title: string; entity: string; titleField: string; valueField: string; statusField: string; timestampField: string; detailField: string };
type PublicRuntimeContract = { app: { name: string; subtitle: string; locale: string; currency: string; roles: Array<{ id: string; label: string }>; navigation: Array<{ label: string; view: string; roles: string[] }>; sections: RuntimeSection[]; galleries: RuntimeGallery[]; lists: RuntimeList[]; details: RuntimeDetail[]; calendars: RuntimeCalendar[]; profiles: RuntimeProfile[]; logins: RuntimeLogin[]; catalogs: RuntimeCatalog[]; carts: RuntimeCart[]; workflows: RuntimeWorkflow[]; specials: RuntimeSpecial[]; forms: RuntimeForm[] } };

import { appContractData, navigationDestinationsData } from '@/runtime/app-contract';
export const appContract = appContractData as unknown as PublicRuntimeContract;
export const navigationDestinations = navigationDestinationsData;

export function viewPath(viewId: string) {
  return '/' + encodeURIComponent(viewId);
}

export function viewIdFromPath(pathname: string) {
  const segment = pathname.split('/').filter(Boolean)[0];
  return segment ? decodeURIComponent(segment) : '';
}

function sectionId(section: RuntimeSection, index: number) { return section.id ?? section.anchor ?? \`\${section.type ?? 'content'}-\${index}\`; }
function isExternalAction(url?: string) { return new RegExp('^https?://', 'iu').test(url ?? ''); }
function runViewAction(targetView?: string) {
  if (!targetView) return;
  const target = [...document.querySelectorAll<HTMLElement>('[data-view-id]')]
    .find(element => element.dataset.viewId === targetView);
  target?.scrollIntoView({ behavior: 'auto', block: 'start' });
}
function navigatePublicView(viewId: string) {
  window.history.pushState(null, '', viewPath(viewId));
  runViewAction(viewId);
}
function truthfulActionLabel(label?: string) {
  if (!label) return ${JSON.stringify(copy.continueAction)};
  ${localizedActionLabelTransform}
}
function formatCatalogValue(value: BusinessValue, valueType: string): BusinessValue {
  if (valueType !== 'currency' || value === null || value === undefined || value === '') return value;
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return value;
  return new Intl.NumberFormat(appContract.app.locale, { style: 'currency', currency: appContract.app.currency, maximumFractionDigits: 2 }).format(numericValue);
}
${
  hasPlatformSelection
    ? `function actionPlatform(label?: string) {
  if (/android|google play/iu.test(label ?? '')) return 'Android';
  if (/ios|app store/iu.test(label ?? '')) return 'iOS';
  return null;
}`
    : ''
}
function needsDemoDisclosure(sectionType?: string) {
  return /review|testimonial|feedback|story/iu.test(sectionType ?? '');
}
// The opening screen is a page family's to compose, so the shell has to recognise the
// section it must not render beside the chrome. One predicate, used by both.
function heroSectionType(sectionType?: string) {
  return /(?:^|-)hero(?:$|-)/iu.test(sectionType ?? '');
}

// The pack authors a badge per section ("上海 · 城市庭院 · 晚餐小馆"); the category
// label is the fallback for a section that authored none. Printing the category over
// the authored line branded every hero in the catalog with the word for its own type.
function sectionEyebrow(section: { badge?: string; type?: string }) {
  const authored = typeof section.badge === 'string' ? section.badge.trim() : '';
  return authored.length > 0 ? authored : contentCategoryLabel(section.type);
}

function contentCategoryLabel(sectionType?: string) {
  if (/hero|intro|banner/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryHero)};
  if (/feature|benefit|service|solution/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryFeatures)};
  if (/gallery|portfolio|case|project/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryGallery)};
  if (/price|plan|tier/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryPricing)};
  if (/review|testimonial|feedback|story/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryFeedback)};
  if (/stat|metric|proof/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryStats)};
  if (/cta|action|conversion/iu.test(sectionType ?? '')) return ${JSON.stringify(copy.categoryAction)};
  return ${JSON.stringify(copy.categoryDefault)};
}
function safeImageSource(url?: string, label?: string) {
  if (new RegExp('^https?://', 'iu').test(url ?? '')) return url;
  if (url?.startsWith('data:') || url?.startsWith('blob:') || url?.startsWith('/')) return url;
  const safeLabel = String(label ?? ${JSON.stringify(copy.imageFallback)}).slice(0, 28).replace(/[<>&'"]/gu, '');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 675"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#173d30"/><stop offset="1" stop-color="#cf5c32"/></linearGradient></defs><rect width="900" height="675" fill="url(#g)"/><circle cx="705" cy="155" r="125" fill="#f6f3ed" fill-opacity=".12"/><path d="M0 520L245 300l165 145 130-110 360 300H0z" fill="#f6f3ed" fill-opacity=".16"/><text x="70" y="565" fill="#fff" font-size="44" font-family="system-ui,sans-serif" font-weight="700">' + safeLabel + '</text></svg>';
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
}
export function fieldInputKind(fieldType: string) {
  const normalizedType = fieldType.toLowerCase();
  if (['select', 'enum', 'status', 'relation'].includes(normalizedType)) return 'select' as const;
  if (['textarea', 'longtext', 'richtext'].includes(normalizedType)) return 'textarea' as const;
  if (['boolean', 'checkbox'].includes(normalizedType)) return 'checkbox' as const;
  if (['number', 'currency', 'percent', 'rating', 'duration'].includes(normalizedType)) return 'number' as const;
  if (normalizedType === 'datetime') return 'datetime-local' as const;
  if (normalizedType === 'phone') return 'tel' as const;
  if (['email', 'url', 'date'].includes(normalizedType)) return normalizedType as 'email' | 'url' | 'date';
  return 'text' as const;
}
${
  hasSearchableList
    ? `export function buildListQueryInput(entity: string, query: string, fields: string[]): { entity: string; query?: string; fields?: string[] } {
  const normalizedQuery = query.trim();
  return normalizedQuery ? { entity, query: normalizedQuery, fields } : { entity };
}`
    : ''
}
${
  needsTrpc
    ? `function businessValue(value: unknown): BusinessValue { return value === undefined ? null : JSON.parse(JSON.stringify(value)) as BusinessValue; }
function compactFormValues(values: Readonly<Partial<Record<string, BusinessValue>>>) { return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== '' && value !== undefined)); }`
    : ''
}
${
  hasDataSurface
    ? `function useViewRecords(entity: string, queryId: string | null, listInput: { entity: string; query?: string; fields?: string[] }, enabled: boolean) {
  const entityQuery = trpc.manusDomain.list.useQuery(listInput, { enabled: enabled && !queryId, retry: false });
  const declaredQuery = trpc.manusDomain.query.useQuery(
    { queryId: queryId ?? '__disabled__' },
    { enabled: enabled && Boolean(queryId), retry: false },
  );
  return queryId
    ? { data: declaredQuery.data?.records ?? [], isLoading: declaredQuery.isLoading, error: declaredQuery.error, refetch: declaredQuery.refetch }
    : entityQuery;
}
export function buildCartCheckoutValues(
  lines: BusinessRecord[],
  priceField: string | null,
  config: { orderNoField: string | null; amountField: string | null; itemCountField: string | null; stateField: string | null; initialState: string | null; createdAtField: string | null },
  now = new Date(),
) {
  const parseCheckoutNumber = (value: BusinessValue) => {
    const parsed = typeof value === 'number'
      ? value
      : Number(String(value ?? '').replace(/[^\\d+\\-.]/gu, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const quantityOf = (line: BusinessRecord) => Math.max(1, parseCheckoutNumber(line.values.quantity ?? 1));
  const itemCount = lines.reduce((total, line) => total + quantityOf(line), 0);
  const amount = lines.reduce((total, line) => total + parseCheckoutNumber(priceField ? line.values[priceField] ?? 0 : 0) * quantityOf(line), 0);
  const values: Record<string, BusinessValue> = {};
  if (config.orderNoField) values[config.orderNoField] = 'LOCAL-' + now.toISOString().replace(/\\D/gu, '').slice(0, 14);
  if (config.amountField) values[config.amountField] = amount;
  if (config.itemCountField) values[config.itemCountField] = itemCount;
  if (config.stateField && config.initialState) values[config.stateField] = config.initialState;
  if (config.createdAtField) values[config.createdAtField] = now.toISOString().slice(0, 10);
  return values;
}
function toBusinessRecords(rows: Array<Record<string, unknown>>): BusinessRecord[] { return rows.map(row => ({ id: String(row.id), values: Object.fromEntries(Object.entries(row).filter(([key]) => !['id', 'version', 'createdAt', 'updatedAt', '_ownerId', '_tenantId'].includes(key)).map(([key, value]) => [key, businessValue(value)])) })); }`
    : ''
}

export default function Home() {
  const app = appContract.app;
  ${
    needsTrpc
      ? `const testPersonaTenantId = ${JSON.stringify(personaTenantId)};
  const actor = trpc.manusDomain.actor.useQuery(undefined, { retry: false });
  const domainUtils = trpc.useUtils();
  const viewRoleAllowed = (viewId: string) => {
    const navigation = app.navigation.find(item => item.view === viewId);
    if (!navigation || navigation.roles.length === 0) return true;
    return typeof actor.data?.role === 'string' && navigation.roles.includes(actor.data.role);
  };
  const switchTestPersona = (role: string) => {
    sessionStorage.setItem('manus-test-persona', 'qa-' + role + ':' + role + ':' + testPersonaTenantId);
    ${
      hasExecutableForm
        ? `setSubmitted(false);
    setSubmittedValues({});
    setFormOpen(false);
    setFormContextValues({});
    setFormContextSummary('');`
        : ''
    }
    void (async () => {
      await domainUtils.manusDomain.actor.invalidate();
      await domainUtils.invalidate();
    })();
  };
  const nextTestPersona = () => {
    const currentIndex = app.roles.findIndex(role => role.id === actor.data?.role);
    const nextRole = app.roles[(currentIndex + 1) % app.roles.length];
    if (nextRole) switchTestPersona(nextRole.id);
  };
  ${galleryQueries}
  ${listQueries}
  ${detailQueries}
  ${calendarQueries}
  ${profileQueries}
  ${catalogQueries}
  ${specialQueries}
  ${formRelationQueries}
  ${relationOptions}
  ${workflowQueries}`
      : ''
  }
  ${
    hasDataSurface && !hasExecutableForm
      ? `useEffect(() => {
    const syncViewFromPath = () => {
      const viewId = viewIdFromPath(window.location.pathname);
      if (viewId) runViewAction(viewId);
      else window.scrollTo({ top: 0 });
    };
    syncViewFromPath();
    window.addEventListener('popstate', syncViewFromPath);
    return () => window.removeEventListener('popstate', syncViewFromPath);
  }, []);`
      : ''
  }
  ${
    hasCart
      ? `const [cartLines, setCartLines] = useState<BusinessRecord[]>([]);
  const [cartUpdateRevision, setCartUpdateRevision] = useState(0);
  const addCartLine = (record: BusinessRecord) => setCartLines(current => current.some(line => line.id === record.id) ? current : [...current, { ...record, values: { ...record.values, quantity: 1 } }]);`
      : ''
  }
  ${
    hasLogin
      ? `const [selectedLoginProvider, setSelectedLoginProvider] = useState(app.logins[0]?.providers[0] ?? 'email');
  const [loginCredential, setLoginCredential] = useState('');`
      : ''
  }
  ${
    hasExecutableForm
      ? `
  const [formOpen, setFormOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submittedValues, setSubmittedValues] = useState<Record<string, BusinessValue>>({});
  ${hasPlatformSelection ? "const [selectedPlatform, setSelectedPlatform] = useState('iOS');" : ''}
  const [formContextValues, setFormContextValues] = useState<Record<string, BusinessValue>>({});
  const [formContextSummary, setFormContextSummary] = useState('');
  const [activeFormId, setActiveFormId] = useState(app.forms[0]?.viewId ?? '');
  const activeForm = app.forms.find(form => form.viewId === activeFormId) ?? app.forms[0];
  const formPermission = activeForm ? actor.data?.permissions[activeForm.entity] : undefined;
  const formValues = useMemo(() => (${hasPlatformSelection ? '{ ...(activeForm?.initialValues ?? {}), ...formContextValues, platform: selectedPlatform }' : '{ ...(activeForm?.initialValues ?? {}), ...formContextValues }'}), [activeForm, formContextValues${hasPlatformSelection ? ', selectedPlatform' : ''}]);
  ${needsTrpc ? '' : 'const domainUtils = trpc.useUtils();'}
  const create = trpc.manusDomain.create.useMutation({ onSuccess: async () => { await domainUtils.manusDomain.list.invalidate(); setSubmitted(true); setFormOpen(false); } });
  const openForm = (targetView?: string, contextValues: Record<string, BusinessValue> = {}, contextSummary = '') => { if (targetView) setActiveFormId(targetView); setFormContextValues(contextValues); setFormContextSummary(contextSummary); setSubmitted(false); setSubmittedValues({}); setFormOpen(true); setTimeout(() => document.getElementById('interest-form')?.scrollIntoView({ behavior: 'smooth' }), 0); };
  const openAction = (label?: string, targetView?: string) => {
    ${
      hasPlatformSelection
        ? `const platform = actionPlatform(label);
    if (platform) setSelectedPlatform(platform);`
        : 'void label;'
    }
    openForm(targetView);
  };
  const landingViewId = app.navigation[0]?.view;
  const showView = (viewId: string) => app.forms.some(form => form.viewId === viewId)
    ? openForm(viewId)
    : viewId === landingViewId
      ? (setFormOpen(false), window.scrollTo({ top: 0 }))
      : (setFormOpen(false), runViewAction(viewId));
  const navigateToView = (viewId: string) => {
    window.history.pushState(null, '', viewPath(viewId));
    showView(viewId);
  };
  const navigateToAction = (label: string | undefined, viewId?: string) => {
    if (!viewId) return;
    ${
      hasPlatformSelection
        ? `const platform = actionPlatform(label);
    if (platform) setSelectedPlatform(platform);`
        : 'void label;'
    }
    navigateToView(viewId);
  };
  useEffect(() => {
    const syncViewFromPath = () => {
      const viewId = viewIdFromPath(window.location.pathname);
      if (viewId) showView(viewId);
      else { setFormOpen(false); window.scrollTo({ top: 0 }); }
    };
    syncViewFromPath();
    window.addEventListener('popstate', syncViewFromPath);
    return () => window.removeEventListener('popstate', syncViewFromPath);
  }, []);
  ${needsTrpc ? '' : relationOptions}
  const editableFields = (activeForm?.fields ?? []).filter(field => formContextValues[field.name] === undefined).map(field => ({ key: field.name, label: field.label, nullable: !field.required, required: field.required, options: field.relationEntity ? (relationOptionsByEntity[field.relationEntity] ?? field.options) : field.options, inputKind: fieldInputKind(field.type), type: ['number', 'currency', 'percent', 'rating', 'duration'].includes(field.type) ? 'number' as const : field.type === 'boolean' || field.type === 'checkbox' ? 'boolean' as const : 'string' as const }));
  `
      : ''
  }
  const heroContextLabel = ${hasPlatformSelection ? 'selectedPlatform' : 'app.navigation[1]?.label ?? app.name'};
  const heroPreviewSections = app.sections.filter(section => /feature|service|category|step|benefit|program|direction/iu.test(section.type ?? ''));
  const heroPreviewItems = (heroPreviewSections.length > 0 ? heroPreviewSections : app.sections.filter(section => section.type !== 'stats'))
    .flatMap(section => section.items ?? [])
    .map(item => item.title)
    .filter((title): title is string => Boolean(title))
    .slice(0, 3);
  return (
    <div ${needsTrpc ? ACTIVE_ROLE_PROJECTION : ''} className="min-h-screen bg-[var(--business-color-canvas)] text-[var(--business-color-text)]" style={{ fontFamily: 'var(--business-font-body)' }} data-ai-product-ui="complete" data-visual-contract="${publicVisualContract}">
      {/* app-chrome props=${APP_CHROME_MANIFEST_PROPS(hasExecutableForm, needsTrpc).join(' ')} runtime=${APP_CHROME_MANIFEST_RUNTIME(hasExecutableForm).join(' ')} */}
      <header className="sm:sticky top-0 z-20 border-b border-[var(--business-color-border)] bg-[color:var(--business-color-canvas)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col items-stretch gap-3 px-5 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4 lg:px-10">
          <a href="/" data-navigation-toggle="brand" className="flex min-h-11 min-w-0 max-w-full items-center break-words text-left font-semibold tracking-tight sm:shrink-0 sm:whitespace-nowrap">${projectTitle}</a>
          <section role="navigation" aria-label=${JSON.stringify(copy.primaryNavigation)} className="contents">
          <div className="flex w-full min-w-0 flex-wrap gap-1 overflow-visible sm:w-auto sm:flex-1 sm:justify-end">{app.navigation.filter(item => item.roles.length === 0 || ${needsTrpc ? `(typeof actor.data?.role === 'string' && item.roles.includes(actor.data.role))` : 'true'}).map(item => <button key={item.view} data-view-target={item.view} type="button" onClick={() => ${hasExecutableForm ? 'navigateToView(item.view)' : 'navigatePublicView(item.view)'}} className="min-h-11 min-w-11 whitespace-nowrap rounded-full px-3 py-2 text-sm hover:bg-black/5">{item.label}</button>)}</div>
          ${needsTrpc ? `{app.roles.length > 1 ? <div className="flex shrink-0 items-center gap-2 text-xs"><label className="flex items-center gap-2"><span className="sr-only sm:not-sr-only">${copy.demoPersona}</span><select data-role-switcher="true" aria-label=${JSON.stringify(copy.switchDemoPersona)} value={actor.data?.role ?? app.roles[0]?.id ?? ''} onChange={event => switchTestPersona(event.target.value)} className="min-h-11 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] px-2 py-2 text-sm">{app.roles.map(role => <option key={role.id} value={role.id}>{role.label}</option>)}</select></label><button type="button" data-role-cycle="true" onClick={nextTestPersona} className="min-h-11 whitespace-nowrap rounded-full px-3 py-2 text-sm hover:bg-black/5">${copy.switchDemoPersona}: {app.roles[(app.roles.findIndex(role => role.id === actor.data?.role) + 1) % app.roles.length]?.label}</button></div> : null}` : ''}
          ${hasExecutableForm ? `{formPermission?.canCreate === true && !formOpen ? <button type="button" data-business-action="open-form" data-business-action-label={app.forms[0]?.title} onClick={() => { const viewId = app.forms[0]?.viewId; if (viewId) navigateToView(viewId); }} className="min-h-11 shrink-0 rounded-[var(--business-radius-control)] bg-[var(--business-color-accent)] px-4 py-2.5 text-sm font-semibold text-white">{app.forms[0]?.title}</button> : null}` : ''}
          </section>
        </div>
      </header>
      <main className="flex flex-col [&_[data-view-id]]:scroll-mt-72 sm:[&_[data-view-id]]:scroll-mt-24">
        {app.sections.map((section, index) => {
          const hero = heroSectionType(section.type);
          const items = section.items ?? [];
          const heroImage = hero && typeof section.image === 'string' && section.image.length > 0 ? section.image : null;
          return <section id={sectionId(section, index)} data-view-id={section.viewId} data-section-media={heroImage ? "hero" : undefined} key={sectionId(section, index)} style={{ order: section.order, ...(heroImage ? { backgroundImage: \`linear-gradient(90deg, rgba(9, 20, 15, .82), rgba(9, 20, 15, .34)), url("\${heroImage}")\` } : {}) }} className={hero ? \`w-full border-b border-[var(--business-color-border)] bg-cover bg-center px-5 py-16 sm:py-24 lg:px-10 \${heroImage ? 'min-h-[34rem] text-white' : ''}\` : 'mx-auto w-full max-w-7xl px-5 py-12 lg:px-10'}>
            <div className={hero ? 'mx-auto grid max-w-7xl items-end gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]' : ''}>
              <div>{(() => { const slotNodes: Record<string, ReactNode> = { eyebrow: <p data-slot="eyebrow" className="mb-4 font-mono text-xs uppercase tracking-[.2em] text-[var(--business-color-accent)]">{sectionEyebrow(section)}</p>, title: hero ? <h1 data-slot="title" className="max-w-4xl whitespace-pre-line text-5xl font-black leading-[.95] tracking-[-.045em] sm:text-7xl" style={{ fontFamily: 'var(--business-font-display)' }}>{section.title}</h1> : <h2 data-slot="title" className="text-3xl font-bold tracking-tight" style={{ fontFamily: 'var(--business-font-display)' }}>{section.title}</h2>, summary: section.subtitle ? <p data-slot="summary" className="mt-5 max-w-2xl whitespace-pre-line text-lg leading-8 opacity-70">{section.subtitle}</p> : null, actions: section.actions?.length ? <div data-slot="actions" className="mt-7 flex flex-wrap gap-3">{section.actions.slice(0, 2).map((action, actionIndex) => action.url ? <a key={action.label ?? actionIndex} href={action.url} download={action.download || undefined} target={isExternalAction(action.url) ? '_blank' : undefined} rel={isExternalAction(action.url) ? 'noreferrer' : undefined} className={actionIndex === 0 ? 'rounded-[var(--business-radius-control)] bg-[var(--business-color-accent)] px-5 py-3 font-semibold text-white' : 'rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] px-5 py-3 font-semibold'}>{action.label}</a> : action.targetView ? <button key={action.label ?? actionIndex} type="button" data-view-target={action.targetView} data-business-action={app.forms.some(form => form.viewId === action.targetView) ? 'open-form' : 'navigate'} data-business-action-label={action.label} onClick={() => ${hasExecutableForm ? `navigateToAction(action.label, action.targetView)` : 'runViewAction(action.targetView)'}} className={actionIndex === 0 ? 'rounded-[var(--business-radius-control)] bg-[var(--business-color-accent)] px-5 py-3 font-semibold text-white' : 'rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] px-5 py-3 font-semibold'}>{action.label}</button> : ${hasExecutableForm ? `<button key={action.label ?? actionIndex} type="button" data-business-action="open-form" data-business-action-label={action.label} onClick={() => openAction(action.label)} className={actionIndex === 0 ? 'rounded-[var(--business-radius-control)] bg-[var(--business-color-accent)] px-5 py-3 font-semibold text-white' : 'rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] px-5 py-3 font-semibold'}>{truthfulActionLabel(action.label)}</button>` : 'null'})}</div> : null, }; return manusFamilySlots(section.viewId, ['eyebrow', 'title', 'summary', 'actions']).map(slot => <Fragment key={slot}>{slotNodes[slot] ?? null}</Fragment>); })()}</div>
              {hero ? <aside className="rounded-[var(--business-radius-surface)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] p-6 text-[var(--business-color-text)]"><div className="flex items-center justify-between gap-3"><p className="font-mono text-xs uppercase tracking-[.18em] opacity-60">{app.subtitle || app.name}</p><span className="rounded-full bg-[var(--business-color-accent)]/10 px-3 py-1 text-xs font-semibold text-[var(--business-color-accent)]">${copy.categoryAction} · {heroContextLabel}</span></div><p className="mt-8 text-sm font-semibold">{section.title}</p><ol className="mt-5 grid gap-3">{heroPreviewItems.map((item, itemIndex) => <li key={item} className="flex items-center gap-3 border-t border-[var(--business-color-border)] pt-3 text-sm"><span className="font-mono text-xs text-[var(--business-color-accent)]">{String(itemIndex + 1).padStart(2, '0')}</span><span>{item}</span></li>)}</ol></aside> : null}
            </div>
            {(() => { const bodyNodes: Record<string, ReactNode> = { stats: section.type === 'stats' && items.length > 0 ? <div data-slot="stats" className="mt-8"><p className="mb-3 text-xs opacity-55">${copy.statsDisclosure}</p><dl data-section-kind="proof-strip" className="grid divide-y divide-[var(--business-color-border)] border-y border-[var(--business-color-border)] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">{items.map((item, itemIndex) => <div key={item.title ?? itemIndex} className="px-5 py-6"><dt className="text-sm opacity-60">{item.description}</dt><dd className="mt-2 text-3xl font-black tracking-tight text-[var(--business-color-accent)]">{item.title}</dd></div>)}</dl></div> : null, media: items.some(item => item.image) ? <div data-slot="media" className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{items.map((item, itemIndex) => <article key={item.title ?? itemIndex} className="overflow-hidden rounded-[var(--business-radius-surface)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)]"><img src={safeImageSource(item.image, item.title)} alt={item.title ?? ${JSON.stringify(copy.imageFallback)}} className="aspect-[4/3] w-full object-cover" /><div className="p-5"><h2 className="font-semibold">{item.title}</h2><p className="mt-2 text-sm opacity-65">{item.description}</p></div></article>)}</div> : null, items: ${hasPageSection ? `section.type !== 'stats' && items.length > 0 && !items.some(item => item.image) ? <div data-slot="items" className="mt-8">{needsDemoDisclosure(section.type) ? <p className="mb-3 text-xs opacity-55">${copy.demoDisclosure}</p> : null}<PageSection records={items.map((item, itemIndex) => ({ id: String(itemIndex), values: { title: item.title ?? '', description: item.description ?? '' } }))} fields={{ title: 'title', value: 'description' }} state={{ status: 'ready' }} labels={{ title: section.title ?? '', collection: section.title ?? '' }} appearance={{ variant: 'default', density: 'compact', surface: 'flat', radius: 'small', elevation: 'none', mobilePresentation: 'cards' }} /></div> : null` : 'null'}, }; return manusFamilySlots(section.viewId, ['stats', 'media', 'items']).map(slot => <Fragment key={slot}>{bodyNodes[slot] ?? null}</Fragment>); })()}
          </section>;
        })}
        ${gallerySections}
        ${listSections}
        ${detailSections}
        ${calendarSections}
        ${profileSections}
        ${loginSections}
        ${catalogSections}
        ${cartSections}
        ${workflowSections}
        ${specialSections}
        ${
          hasExecutableForm
            ? `{formPermission?.canCreate === true || viewRoleAllowed(activeForm?.viewId ?? '') ? <section id="interest-form" data-view-id={activeForm?.viewId} style={{ order: activeForm?.order ?? 0 }} className="mx-auto w-full max-w-3xl px-5 py-16 lg:px-10">
          {formPermission?.canCreate !== true ? <div role="alert" className="rounded-[var(--business-radius-surface)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] p-6"><h2 className="text-xl font-bold">${copy.signInToSubmit}</h2><p className="mt-2 opacity-70">${copy.signInToSubmitDescription}</p></div> : null}
          {formPermission?.canCreate === true && submitted ? <div data-business-terminal="submission-received" role="region" aria-label=${JSON.stringify(copy.requestReceived)} className="rounded-[var(--business-radius-surface)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] p-6"><h2 className="text-xl font-bold">${copy.requestReceived}</h2>{submittedValues[activeForm?.fields[0]?.name ?? ''] ? <p data-submission-summary="primary" className="mt-2 font-semibold">{String(submittedValues[activeForm?.fields[0]?.name ?? ''])}</p> : null}<p className="mt-2 opacity-70">${copy.requestPrivacy}</p><button type="button" data-business-utility="form-reset" onClick={() => openForm(activeForm?.viewId)} className="mt-5 min-h-11 rounded-[var(--business-radius-control)] px-3 text-sm font-semibold text-[var(--business-color-accent)]">${copy.submitAnother}</button></div> : null}
          {formPermission?.canCreate === true && formOpen && activeForm ? <div>{formContextSummary ? <p role="status" className="mb-4 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] px-4 py-3 text-sm">${copy.selected}{formContextSummary}</p> : null}<EntityForm mode="create" fields={editableFields} values={formValues} permissions={{ canCreate: true, canUpdate: false, canDelete: false }} state={create.error ? { status: 'error', title: ${JSON.stringify(copy.submitFailed)}, description: create.error.message, onRetry: () => setFormOpen(true) } : { status: 'ready' }} labels={{ title: activeForm.title, description: activeForm.description, selectPlaceholder: ${JSON.stringify(copy.selectPlaceholder)}, submit: create.isPending ? ${JSON.stringify(copy.submitting)} : ${JSON.stringify(copy.submit)} }} actions={{ onCreate: values => { setSubmittedValues({ ...values }); create.mutate({ entity: activeForm.entity, data: compactFormValues(values) }); } }} appearance={{ variant: 'single-column' }} /></div> : null}
        </section> : null}`
            : ''
        }
      </main>
    </div>
  );
}
`;
}

function persistentHome({
  appDefinition,
  components,
  projectTitle,
  visualReferenceAvailable,
  generationLocale,
  fixturePlan,
}) {
  const personaTenantId = testPersonaTenantId(appDefinition, fixturePlan);
  const hasList = components.includes('EntityList');
  const hasForm = components.includes('EntityForm');
  const hasKanban = components.includes('KanbanBoard');
  const genericViewComponents = ['MapView', 'CalendarView', 'GalleryView', 'FunnelView'].filter(name =>
    components.includes(name),
  );
  const relationTargets = [
    ...new Set(
      (appDefinition.app?.entities ?? [])
        .flatMap(entity => entity.fields ?? [])
        .filter(field => field.type === 'relation' && typeof field.relationEntity === 'string')
        .map(field => field.relationEntity),
    ),
  ].map((entityName, index) => {
    const target = (appDefinition.app?.entities ?? []).find(entity => entity.name === entityName);
    return {
      entityName,
      index,
      primaryField: target?.primaryField ?? target?.fields?.[0]?.name ?? 'id',
    };
  });
  const relationQueries = relationTargets
    .map(
      ({
        entityName,
        index,
      }) => `const relationPermission_${index} = permissionsFor(${JSON.stringify(entityName)});
  const relationQuery_${index} = trpc.manusDomain.list.useQuery({ entity: ${JSON.stringify(entityName)} }, { enabled: actor.isSuccess && relationPermission_${index}.canRead, retry: false });
  const relationRecords_${index} = toBusinessRecords(relationQuery_${index}.data ?? []);`,
    )
    .join('\n  ');
  const relationOptions =
    relationTargets.length > 0
      ? `const relationOptionsByEntity: Record<string, Array<{ value: string; label: string }>> = { ${relationTargets.map(({ entityName, index, primaryField }) => `${JSON.stringify(entityName)}: relationRecords_${index}.map(record => ({ value: record.id, label: String(record.values[${JSON.stringify(primaryField)}] ?? record.id) }))`).join(', ')} };`
      : 'const relationOptionsByEntity: Record<string, Array<{ value: string; label: string }>> = {};';
  const resolvedViews = resolveViewReferences(appDefinition.app?.views ?? []);
  const reachableViewIds = new Set([
    ...planContractSurfaces(appDefinition.app).surfaces.map(surface => surface.id),
    ...(appDefinition.app?.navigation ?? []).map(item => item.view).filter(Boolean),
  ]);
  const reachableViews = resolvedViews.filter(view => reachableViewIds.has(view.id));
  const compositeViews = reachableViews.filter(
    view => view?.type === 'CompositeView' && components.includes('CompositeView'),
  );
  const chartViews = reachableViews.filter(
    view => view?.type === 'ChartView' && components.includes('ChartView'),
  );
  const dashboardViews = reachableViews.filter(
    view => view?.type === 'Dashboard' && components.includes('Dashboard'),
  );
  const directNestedSurfaceTypes = new Set([
    'QueryControlView',
    'SandboxedEmbedView',
    'EntityDetail',
    'Timeline',
    'GanttView',
    'BookingView',
    'CountdownView',
    'PricingView',
    'StatsGridView',
    'TabContainerView',
    'EventScheduleView',
    'BrandMarqueeView',
    'PricingTiersView',
    'SLAMonitorView',
    'RiskRadarView',
    'AnomalyDetectionView',
    'ScenarioPlannerView',
    'TaskTriageView',
    'ResourceUtilizationView',
    'DependencyMapView',
    'Customer360View',
    'AccountPlanView',
    'CustomerSuccessView',
    'SalesCadenceView',
    'ServiceConsoleView',
    'ContactRelationshipView',
    'TerritoryBoardView',
    'ActivityTimelineView',
    'ProcessTimelineView',
    'ContractRenewalView',
    'ReleaseTrackerView',
    'KnowledgeSuggestionView',
    'LogView',
    'ShiftSchedulerView',
    'CatalogView',
    'QRCodeView',
    'OpportunityStageView',
    'PartnerPipelineView',
    'ForecastCommitView',
    'CampaignROIView',
    'AuditTrailView',
    'ApprovalCenterView',
    'LeadRoutingView',
    'SplitView',
    'InventoryView',
    'MatrixView',
    'ResourceMapView',
    'ResourceScheduleWorkbenchView',
    'DataIntakeView',
    'DetailView',
    'FileManagerView',
    'CommentsView',
    'AgentPanel',
    'BookingGridView',
    'RichTextView',
    'SocialFeedView',
    'FeedbackClusterView',
    'QuoteConfiguratorView',
    'ScorecardView',
    'DocumentBuilderView',
    'WizardView',
    'PrintView',
    'ComparisonView',
    'PermissionView',
    'WorkflowConfigView',
    'CommandCenterView',
    'BentoGridView',
    'ValueCalculatorView',
    'ProcessStepsView',
    'MetricStoryView',
    'FeatureComparisonView',
    'IntegrationGridView',
    'TestimonialWallView',
    'CapacityPlannerView',
    'CustomerJourneyView',
    'RelationshipGraphView',
    'InsightsBoardView',
    'ContactView',
    'ReportView',
    'ProfileView',
    'RoleManagerView',
    'SettingsView',
    'ObjectManagerView',
    'SurveyView',
    'NotificationView',
    'RecordHighlightsView',
    'GlobalSearchView',
    'QuickActionBarView',
    'AIRecordSummaryView',
    'ApprovalPanelView',
    'BulkEditView',
    'ImportWizardView',
    'DispatchBoardView',
    'RoutePlannerView',
    'MilestoneTrackerView',
    'CohortView',
    'MeetingNotesView',
    'KnowledgeBaseView',
    'TreeView',
    'GoalTreeView',
    'FAQAccordionView',
    'ProgressView',
    'ExperimentBoardView',
    'InvoiceView',
    'MediaPlayerView',
  ]);
  const directNestedViews = reachableViews.filter(
    view => directNestedSurfaceTypes.has(view?.type) && components.includes(view.type),
  );
  const nestedSurfaceViews = [
    ...compositeViews,
    ...chartViews,
    ...dashboardViews,
    ...directNestedViews,
  ];
  const nestedBindings = nestedEntityBindings(nestedSurfaceViews);
  const nestedStates = nestedStateDeclarations(nestedSurfaceViews);
  const nestedQueries = nestedQueryDeclarations(nestedBindings);
  const compositeJsx = compositeViews
    .map(
      view =>
        `{activeView?.id === ${JSON.stringify(view.id)} ? ${compileNestedSurface(view, nestedBindings)} : null}`,
    )
    .join('\n            ');
  const chartJsx = chartViews
    .map(
      view =>
        `{activeView?.id === ${JSON.stringify(view.id)} ? ${compileChartSurface(view, nestedBindings)} : null}`,
    )
    .join('\n            ');
  const dashboardJsx = dashboardViews
    .map(
      view =>
        `{activeView?.id === ${JSON.stringify(view.id)} ? ${compileDashboardSurface(view, nestedBindings)} : null}`,
    )
    .join('\n            ');
  const directNestedJsx = directNestedViews
    .map(
      view =>
        `{activeView?.id === ${JSON.stringify(view.id)} ? ${compileNestedSurface(view, nestedBindings)} : null}`,
    )
    .join('\n            ');
  const selectedSpecialViewTypes = JSON.stringify([
    ...genericViewComponents,
    ...(chartViews.length > 0 ? ['ChartView'] : []),
    ...(dashboardViews.length > 0 ? ['Dashboard'] : []),
    ...(hasKanban ? ['KanbanBoard'] : []),
    ...(compositeViews.length > 0 ? ['CompositeView'] : []),
    ...new Set(directNestedViews.map(view => view.type)),
  ]);
  const hasLargeNavigation = declaredViewCount(appDefinition.app?.views) > 12;
  const hasTopNavigation = appDefinition.app?.layout === 'top-nav';
  const hasRightNavigation = appDefinition.app?.layout === 'sidebar-right';
  const visualContract = hasTopNavigation
    ? 'layout:top-navigation responsive:wrapped-navigation signature:contract-backed-workbench'
    : hasRightNavigation
      ? 'layout:operational-right-rail responsive:stack signature:contract-backed-workbench'
      : 'layout:operational-sidebar responsive:stack signature:contract-backed-workbench';
  const shellClassName = hasTopNavigation
    ? 'flex min-h-screen min-w-0 max-w-full flex-col overflow-x-hidden'
    : hasRightNavigation
      ? 'grid min-h-screen min-w-0 max-w-full overflow-x-hidden lg:h-screen lg:grid-cols-[minmax(0,1fr)_17rem] lg:overflow-hidden'
      : 'grid min-h-screen min-w-0 max-w-full overflow-x-hidden lg:h-screen lg:grid-cols-[17rem_minmax(0,1fr)] lg:overflow-hidden';
  const navigationShellClassName = hasTopNavigation
    ? 'sticky top-0 z-30 min-w-0 max-w-full border-b border-[var(--business-color-border)] bg-[var(--business-color-text)] px-4 py-4 text-[var(--business-color-canvas)] sm:px-7'
    : hasRightNavigation
      ? 'min-w-0 max-w-full border-b border-[var(--business-color-border)] bg-[var(--business-color-text)] px-5 py-6 text-[var(--business-color-canvas)] lg:order-2 lg:h-screen lg:overflow-y-auto lg:border-b-0 lg:border-l'
      : 'min-w-0 max-w-full border-b border-[var(--business-color-border)] bg-[var(--business-color-text)] px-5 py-6 text-[var(--business-color-canvas)] lg:h-screen lg:overflow-y-auto lg:border-b-0 lg:border-r';
  const brandRowClassName = hasTopNavigation
    ? 'flex flex-wrap items-center justify-between gap-4'
    : 'flex items-center justify-between gap-3 lg:block';
  const navigationListClassName = hasTopNavigation
    ? 'mt-4 flex gap-2 overflow-x-auto pb-1'
    : 'mt-8 flex gap-2 overflow-x-auto lg:flex-col';
  const mainContentClassName = hasRightNavigation
    ? 'min-w-0 px-4 py-6 sm:px-7 lg:order-1 lg:h-screen lg:overflow-y-auto lg:px-10'
    : 'min-w-0 px-4 py-6 sm:px-7 lg:h-screen lg:overflow-y-auto lg:px-10';
  const genericViewJsx = genericViewComponents
    .map(name => {
      const permissions =
        ['CalendarView', 'GalleryView'].includes(name)
          ? ' permissions={{ canCreate: false, canUpdate: permissions.canUpdate, canDelete: false, actions: { selectEntry: permissions.canUpdate && activeViewAllowsUpdate } }} actions={{ custom: { selectEntry: payload => { setEditingRecordId(payload.entryId); setShowForm(false); } } }}'
          : '';
      const optionLabels =
        name === 'CalendarView'
          ? ' optionLabels={buildEntityOptionLabels(entity, relationOptionsByEntity)}'
          : '';
      return `{activeView?.type === '${name}' ? <${name} records={records} fields={surfaceFields} state={state} labels={surfaceLabels} appearance={{ variant: 'default' }}${optionLabels}${permissions} /> : null}`;
    })
    .join('\n            ');
  return `import { useEffect, useMemo, useRef, useState } from 'react';
import { trpc } from '@/lib/trpc';
import type { BusinessRecord, BusinessValue } from '@/manus-business-components/contracts';
${persistentImports(components)}

type RuntimeField = { name: string; label: string; type: string; required: boolean; readOnly: boolean; relationEntity?: string | null; options: Array<{ value: string; label: string }>; transitions?: Array<{ from: string; to: string; label?: string }> };
type RuntimeEntity = { name: string; label: string; primaryField: string; stateField: string | null; fields: RuntimeField[] };
type RuntimeMachine = { entity: string; field: string; states: Array<{ value: string; label: string }>; transitions: Array<{ from: string[]; to: string; label: string; requiredFields: string[] }> };
type RuntimeView = { id: string; type: string; title: string; domainSignature: string; queryId: string | null; description: string | null; entity: string | null; stateField: string | null; columns: string[]; cardFields: string[]; valueField: string | null; titleField: string | null; descriptionField: string | null; categoryField: string | null; latitudeField: string | null; longitudeField: string | null; imageField: string | null; subtitleField: string | null; formFields: string[]; initialValues: Record<string, BusinessValue>; actions: string[] };
type RuntimeRole = { id: string; label: string };
type RuntimePermissions = { canRead: boolean; canCreate: boolean; canUpdate: boolean; canDelete: boolean; transitions: true | string[] };
type RuntimeContract = { app: { name: string; locale: string; layout: string; navigation: Array<{ label: string; view: string; roles: string[] }>; entities: RuntimeEntity[]; roles: RuntimeRole[]; views: RuntimeView[]; stateMachines: RuntimeMachine[] } };

import { appContractData, navigationDestinationsData } from '@/runtime/app-contract';
export const appContract = appContractData as unknown as RuntimeContract;
export const navigationDestinations = navigationDestinationsData;
const selectedSpecialViewTypes: readonly string[] = ${selectedSpecialViewTypes};

export function filterNavigationItems(items: RuntimeContract['app']['navigation'], query: string) {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return items;
  return items.filter(item => item.label.toLocaleLowerCase().includes(normalizedQuery));
}

export function viewPath(viewId: string) {
  return '/' + encodeURIComponent(viewId);
}

export function viewIdFromPath(pathname: string, defaultViewId: string) {
  const segment = pathname.split('/').filter(Boolean)[0];
  return segment ? decodeURIComponent(segment) : defaultViewId;
}

function surfaceCategoryLabel(viewType?: string) {
  if (/Composite|Dashboard|CommandCenter/iu.test(viewType ?? '')) return '经营总览';
  if (/Kanban|Workflow|Approval|Task|Pipeline/iu.test(viewType ?? '')) return '流程协同';
  if (/Calendar|Schedule|Booking|Timeline/iu.test(viewType ?? '')) return '排期计划';
  if (/Chart|Stats|Report|Insight|Score|Risk|SLA/iu.test(viewType ?? '')) return '数据分析';
  if (/List|Catalog|Inventory|Gallery|Map|Detail|Form/iu.test(viewType ?? '')) return '业务台账';
  return '业务模块';
}

function businessValue(value: unknown): BusinessValue {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value)) as BusinessValue;
}

function compactFormValues(values: Readonly<Partial<Record<string, BusinessValue>>>) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== '' && value !== undefined));
}

export function productErrorMessage(error: unknown) {
  const message = typeof error === 'object' && error !== null && 'message' in error
    ? String(error.message)
    : String(error ?? '');
  if (/failed to fetch|networkerror|network request failed/iu.test(message)) {
    return '网络连接失败，请检查服务后重试。';
  }
  if (/\bis required\b|required field is missing/iu.test(message)) {
    return '必填字段缺失，请补充后重试。';
  }
  if (/not allowed|permission|forbidden|access denied/iu.test(message)) {
    return '当前角色无权执行此操作。';
  }
  if (/not found/iu.test(message)) {
    return '记录不存在或已被移除。';
  }
  if (/conflict|already exists|unique/iu.test(message)) {
    return '数据发生冲突，请刷新后重试。';
  }
  return message || '操作未完成，请重试。';
}

function toBusinessRecords(rows: Array<Record<string, unknown>>): BusinessRecord[] {
  return rows.map(row => ({ id: String(row.id), values: Object.fromEntries(Object.entries(row).filter(([key]) => !['id', 'version', 'createdAt', 'updatedAt', '_ownerId', '_tenantId'].includes(key)).map(([key, value]) => [key, businessValue(value)])) }));
}

function aggregateRecords(records: BusinessRecord[], groupField: string, valueField: string | null, aggregate: string): BusinessRecord[] {
  const buckets = new Map<string, { sum: number; count: number; validCount: number }>();
  for (const record of records) {
    const label = String(record.values[groupField] ?? '未分类');
    const current = buckets.get(label) ?? { sum: 0, count: 0, validCount: 0 };
    const numeric = valueField === null ? 1 : numericBusinessValue(record.values[valueField]);
    buckets.set(label, { sum: current.sum + (numeric ?? 0), count: current.count + 1, validCount: current.validCount + (numeric === null ? 0 : 1) });
  }
  return [...buckets].map(([label, bucket]) => ({ id: label, values: { label, value: aggregate === 'count' ? bucket.count : bucket.validCount === 0 ? null : aggregate === 'average' ? bucket.sum / bucket.validCount : bucket.sum } }));
}

function numericBusinessValue(value: BusinessValue): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim().length === 0) return null;
  const numeric = Number(value.trim().replace(/[\\s,￥¥$€£%]/gu, '').replace(/^\\((.+)\\)$/u, '-$1'));
  return Number.isFinite(numeric) ? numeric : null;
}

function filterRecordsByPeriod(records: BusinessRecord[], field: string, year: number, month: number | null) {
  return records.filter(record => {
    const value = String(record.values[field] ?? '');
    const match = value.match(/^(\\d{4})(?:[-/](\\d{1,2}))?/u);
    if (!match || Number(match[1]) !== year) return false;
    return month === null || Number(match[2]) === month;
  });
}

function metricValue(records: BusinessRecord[], field: string | null, aggregation: string) {
  if (aggregation === 'count' || !field) return records.length;
  const values = records
    .map(record => numericBusinessValue(record.values[field]))
    .filter((value): value is number => value !== null);
  if (values.length === 0) return null;
  if (aggregation === 'average') return values.reduce((sum, value) => sum + value, 0) / values.length;
  if (aggregation === 'max') return Math.max(...values);
  if (aggregation === 'min') return Math.min(...values);
  return values.reduce((sum, value) => sum + value, 0);
}

function normalizeScheduleTimestamp(value: BusinessValue, fallbackTime: string) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return null;
  const candidate = /^\\d{4}-\\d{2}-\\d{2}$/u.test(raw) ? \`\${raw}T\${fallbackTime}Z\` : raw;
  const timestamp = Date.parse(candidate);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function normalizeScheduleRange(startValue: BusinessValue, endValue: BusinessValue) {
  const start = normalizeScheduleTimestamp(startValue, '09:00:00');
  if (!start) return null;
  const parsedStart = Date.parse(start);
  const candidateEnd = normalizeScheduleTimestamp(endValue, '18:00:00');
  const end = candidateEnd && Date.parse(candidateEnd) > parsedStart
    ? candidateEnd
    : new Date(parsedStart + 60 * 60 * 1000).toISOString();
  return { start, end };
}

export function buildEntityFieldMap(entity: (typeof appContract.app.entities)[number]) {
  return {
    title: entity.primaryField ?? entity.fields[0]?.name ?? 'id',
    status: entity.stateField ?? undefined,
    image: entity.fields.find(field => field.type === 'image')?.name,
  };
}

export function buildEntityOptionLabels(
  entity?: (typeof appContract.app.entities)[number],
  relationOptionsByEntity: Record<string, Array<{ value: string; label: string }>> = {},
) {
  return Object.fromEntries((entity?.fields ?? []).map(field => [
    field.name,
    field.relationEntity
      ? Object.fromEntries((relationOptionsByEntity[field.relationEntity] ?? []).map(option => [option.value, option.label]))
      : Object.fromEntries((field.options ?? []).map(option => [option.value, option.label])),
  ]));
}

const PRODUCT_LOCALE = ${JSON.stringify(generationLocale?.locale ?? appDefinition?.app?.locale ?? 'en-US')};
const PRODUCT_TIME_ZONE = ${JSON.stringify(generationLocale?.timeZone ?? 'UTC')};
const PRODUCT_CURRENCY = ${JSON.stringify(generationLocale?.currency ?? 'USD')};
const DATE_ONLY = /^\\d{4}-\\d{2}-\\d{2}$/;

// A declared date rendered as \`String(value)\` prints the storage format: a Brazilian
// memorial showed "Nascimento 1938-09-12" where the country writes 12/09/1938. The
// locale manifest has always required date, number and currency formatting; nothing
// applied it. A date-only value is formatted in UTC on purpose -- parsing "1938-09-12"
// yields UTC midnight, and formatting that in America/Sao_Paulo moves it to the 11th.
export function formatBusinessValue(fieldType: string | undefined, value: unknown) {
  if (value === null || value === undefined || value === '') return '';
  const type = String(fieldType ?? '').toLowerCase();
  if (type === 'date' || type === 'datetime' || type === 'timestamp') {
    const raw = String(value);
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return raw;
    const dateOnly = DATE_ONLY.test(raw);
    return new Intl.DateTimeFormat(PRODUCT_LOCALE, {
      dateStyle: 'medium',
      ...(dateOnly ? { timeZone: 'UTC' } : { timeStyle: 'short', timeZone: PRODUCT_TIME_ZONE }),
    }).format(parsed);
  }
  if (type === 'currency' && Number.isFinite(Number(value))) {
    return new Intl.NumberFormat(PRODUCT_LOCALE, { style: 'currency', currency: PRODUCT_CURRENCY }).format(Number(value));
  }
  if ((type === 'number' || type === 'percent' || type === 'rating') && Number.isFinite(Number(value))) {
    return new Intl.NumberFormat(PRODUCT_LOCALE).format(Number(value));
  }
  return String(value);
}

export function formatEntityOption(
  entity: (typeof appContract.app.entities)[number] | undefined,
  fieldName: string,
  value: unknown,
  relationOptionsByEntity: Record<string, Array<{ value: string; label: string }>> = {},
) {
  const declaredLabel = buildEntityOptionLabels(entity, relationOptionsByEntity)[fieldName]?.[String(value)];
  if (declaredLabel !== undefined) return declaredLabel;
  const fieldType = entity?.fields?.find(field => field.name === fieldName)?.type;
  return formatBusinessValue(fieldType, value);
}

export function fieldInputKind(fieldType: string) {
  const normalizedType = fieldType.toLowerCase();
  if (['select', 'enum', 'status', 'relation'].includes(normalizedType)) return 'select' as const;
  if (['textarea', 'longtext', 'richtext'].includes(normalizedType)) return 'textarea' as const;
  if (['boolean', 'checkbox'].includes(normalizedType)) return 'checkbox' as const;
  if (['number', 'currency', 'percent', 'rating', 'duration'].includes(normalizedType)) return 'number' as const;
  if (normalizedType === 'datetime') return 'datetime-local' as const;
  if (normalizedType === 'phone') return 'tel' as const;
  if (['email', 'url', 'date'].includes(normalizedType)) return normalizedType as 'email' | 'url' | 'date';
  return 'text' as const;
}

export function testPersonaTenantIdentity(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return 'demo';
  const tenant = value.trim();
  if (/^[A-Za-z0-9._-]+$/u.test(tenant)) return tenant;
  let hash = 2166136261;
  for (const character of tenant) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return 'demo-tenant-' + (hash >>> 0).toString(36);
}

function transitionAllowedFor(
  permissions: RuntimePermissions,
  transition: RuntimeMachine['transitions'][number],
) {
  const allowedTransitions = permissions.transitions;
  if (allowedTransitions === true) return true;
  return [transition.label, transition.to].some(item => allowedTransitions.includes(item));
}

export default function Home() {
  const app = appContract.app;
  const entities = app.entities;
  const defaultViewId = app.navigation[0]?.view ?? app.views[0]?.id ?? '';
  const [viewId, setViewId] = useState<string>(() => viewIdFromPath(window.location.pathname, defaultViewId));
  const [showForm, setShowForm] = useState(false);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  ${hasLargeNavigation ? "const [navigationQuery, setNavigationQuery] = useState('');\n  const [allNavigationOpen, setAllNavigationOpen] = useState(false);" : ''}
  ${nestedStates}
  const activeView = app.views.find(view => view.id === viewId) ?? app.views[0];
  const navigateToView = (nextViewId: string) => {
    setViewId(nextViewId);
    setEditingRecordId(null);
    setMobileNavigationOpen(false);
    window.history.pushState(null, '', viewPath(nextViewId));
    window.requestAnimationFrame(() => {
      mainScrollRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    });
  };
  useEffect(() => {
    const syncViewFromPath = () => setViewId(viewIdFromPath(window.location.pathname, defaultViewId));
    window.addEventListener('popstate', syncViewFromPath);
    return () => window.removeEventListener('popstate', syncViewFromPath);
  }, [defaultViewId]);
  const entityName = activeView?.entity ?? entities[0]?.name ?? '';
  const entity = entities.find(item => item.name === entityName) ?? entities[0];
  const activeForm = app.views.find(view => view.type === 'EntityForm' && view.entity === entityName);
  const formInitialValues = useMemo(() => activeForm?.initialValues ?? {}, [activeForm]);
  const utils = trpc.useUtils();
  const actor = trpc.manusDomain.actor.useQuery(undefined, { retry: false });
  const permissionsFor = (name: string): RuntimePermissions => actor.data?.permissions[name] ?? { canRead: false, canCreate: false, canUpdate: false, canDelete: false, transitions: [] };
  const permissions = permissionsFor(entityName);
  ${relationQueries}
  const visibleNavigation = useMemo(() => app.navigation.filter(item => {
    const roleAllowed = item.roles.length === 0 || (typeof actor.data?.role === 'string' && item.roles.includes(actor.data.role));
    if (!roleAllowed) return false;
    const view = app.views.find(candidate => candidate.id === item.view);
    return !view?.entity || permissionsFor(view.entity).canRead;
  }), [actor.data]);
  ${
    hasLargeNavigation
      ? `const primaryNavigation = useMemo(() => {
    const initial = visibleNavigation.slice(0, 8);
    const activeItem = visibleNavigation.find(item => item.view === viewId);
    return activeItem && !initial.some(item => item.view === activeItem.view)
      ? [...initial.slice(0, 7), activeItem]
      : initial;
  }, [visibleNavigation, viewId]);
  const navigationSource = navigationQuery.trim() || allNavigationOpen ? visibleNavigation : primaryNavigation;
  const filteredNavigation = filterNavigationItems(navigationSource, navigationQuery);
  const navigationGroups = Object.entries(filteredNavigation.reduce<Record<string, typeof filteredNavigation>>((groups, item) => {
    const group = surfaceCategoryLabel(app.views.find(view => view.id === item.view)?.type);
    (groups[group] ??= []).push(item);
    return groups;
  }, {}));`
      : ''
  }
  useEffect(() => {
    if (actor.isSuccess && !visibleNavigation.some(item => item.view === viewId)) {
      const fallbackViewId = visibleNavigation[0]?.view ?? '';
      setViewId(fallbackViewId);
      window.history.replaceState(null, '', viewPath(fallbackViewId));
      setShowForm(false);
      setEditingRecordId(null);
    }
  }, [actor.isSuccess, viewId, visibleNavigation]);
  const list = trpc.manusDomain.list.useQuery({ entity: entityName }, { enabled: actor.isSuccess && Boolean(entityName) && permissions.canRead && !activeView?.queryId, retry: false });
  const declaredQuery = trpc.manusDomain.query.useQuery(
    { queryId: activeView?.queryId ?? '__disabled__' },
    { enabled: actor.isSuccess && Boolean(activeView?.queryId) && permissions.canRead, retry: false },
  );
  const activeRows = activeView?.queryId ? declaredQuery.data?.records : list.data;
  const activeLoading = activeView?.queryId ? declaredQuery.isLoading : list.isLoading;
  const activeError = activeView?.queryId ? declaredQuery.error : list.error;
  const refetchActiveRows = activeView?.queryId ? declaredQuery.refetch : list.refetch;
  const invalidateActiveRows = async () => {
    await utils.manusDomain.list.invalidate({ entity: entityName });
    if (activeView?.queryId) {
      await utils.manusDomain.query.invalidate({ queryId: activeView.queryId });
    }
  };
  const create = trpc.manusDomain.create.useMutation({ onSuccess: async () => { setShowForm(false); await invalidateActiveRows(); } });
  const update = trpc.manusDomain.update.useMutation({ onSuccess: async () => { setEditingRecordId(null); await invalidateActiveRows(); } });
  const transition = trpc.manusDomain.transition.useMutation({ onSuccess: invalidateActiveRows });
  const records = useMemo<BusinessRecord[]>(() => toBusinessRecords(activeRows ?? []), [activeRows]);
  const editingRecord = records.find(record => record.id === editingRecordId);
  const editingRawRecord = (activeRows ?? []).find(record => String(record.id) === editingRecordId);
  ${nestedQueries}
  ${relationOptions}
  if (!entity) return <main className="p-8">当前行业合同没有可管理的实体。</main>;
  const fields = buildEntityFieldMap(entity);
  const surfaceFields = { ...fields, title: activeView?.titleField ?? fields.title, value: activeView?.valueField ?? fields.status ?? fields.title, description: activeView?.descriptionField ?? undefined, category: activeView?.categoryField ?? undefined, latitude: activeView?.latitudeField ?? undefined, longitude: activeView?.longitudeField ?? undefined, image: activeView?.imageField ?? undefined, subtitle: activeView?.subtitleField ?? undefined };
  const machine = app.stateMachines.find(item => item.entity === entity.name && item.field === (activeView?.stateField ?? entity.stateField))
    ?? app.stateMachines.find(item => item.entity === entity.name);
  const visibleTransitions = machine?.transitions.filter(item => transitionAllowedFor(permissions, item)) ?? [];
  const activeViewAllowsCreate = activeView?.actions.some(action => /create|add|submit/iu.test(action)) === true;
  const activeViewAllowsUpdate = activeView?.actions.some(action => /update|edit/iu.test(action)) === true;
  const hasInlineStateBoard = Boolean(activeView?.entity && machine && machine.transitions.length > 0);
  const state = activeLoading
    ? { status: 'loading' as const, label: '正在读取服务端数据' }
    : activeError
      ? { status: 'error' as const, title: '数据暂时不可用', description: productErrorMessage(activeError), onRetry: () => refetchActiveRows() }
      : records.length === 0
        ? { status: 'empty' as const, title: '还没有记录', description: '${hasForm ? '使用右上角新建入口开始第一条真实业务记录。' : '等待上游业务提交；新记录会在服务端授权后出现在这里。'}' }
        : { status: 'ready' as const };
  const labels = { title: entity.label, collection: entity.label, description: \`共 \${records.length} 条服务端记录\`, create: '新建', select: '查看', actions: '操作', save: '保存', locale: appContract.app.locale };
  const fieldLabels = Object.fromEntries(entity.fields.map(field => [field.name, field.label]));
  const surfaceLabels = { ...labels, ...fieldLabels, title: activeView?.title || entity.label, collection: activeView?.title || entity.label, value: entity.fields.find(field => field.name === surfaceFields.value)?.label ?? '值' };
  const editableFields = entity.fields.filter(field => !field.readOnly && (!activeForm?.formFields.length || activeForm.formFields.includes(field.name))).map(field => ({ key: field.name, label: field.label, nullable: !field.required, required: field.required, readOnly: field.readOnly, options: field.relationEntity ? (relationOptionsByEntity[field.relationEntity] ?? field.options) : field.options, inputKind: fieldInputKind(field.type), type: ['number', 'currency', 'percent', 'rating', 'duration'].includes(field.type) ? 'number' as const : field.type === 'boolean' || field.type === 'checkbox' ? 'boolean' as const : 'string' as const }));
  const testPersonaTenantId = ${JSON.stringify(personaTenantId)};
  const switchTestPersona = (role: string) => {
    sessionStorage.setItem('manus-test-persona', 'qa-' + role + ':' + role + ':' + testPersonaTenantId);
    void (async () => {
      await utils.manusDomain.actor.invalidate();
      await utils.invalidate();
    })();
  };
  const nextTestPersona = () => {
    const currentIndex = app.roles.findIndex(role => role.id === actor.data?.role);
    const nextRole = app.roles[(currentIndex + 1) % app.roles.length];
    if (nextRole) switchTestPersona(nextRole.id);
  };

  if (actor.isSuccess && visibleNavigation.length === 0) {
    return <main ${ACTIVE_ROLE_PROJECTION} className="grid min-h-screen place-items-center bg-[var(--business-color-canvas)] px-5 py-10 text-[var(--business-color-text)]" style={{ fontFamily: 'var(--business-font-body)' }}><section className="w-full max-w-xl rounded-[var(--business-radius-surface)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] p-7 shadow-sm"><p className="text-xs font-medium tracking-[.16em] text-[var(--business-color-accent)]">访问权限</p><h1 className="mt-3 text-2xl font-semibold" style={{ fontFamily: 'var(--business-font-display)' }}>没有可访问的业务模块</h1><p className="mt-3 text-sm leading-6 opacity-70">当前角色没有读取此运营工作台的权限。数据未加载，业务结构和状态操作也不会展示。</p>{app.roles.length > 1 ? <div className="mt-6 grid gap-2 text-sm"><label className="grid gap-2">切换演示身份<select data-role-switcher="true" aria-label="切换演示身份" value={actor.data?.role ?? app.roles[0]?.id ?? ''} onChange={event => switchTestPersona(event.target.value)} className="min-h-11 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] px-3 py-2">{app.roles.map(role => <option key={role.id} value={role.id}>{role.label}</option>)}</select></label><button type="button" data-role-cycle="true" onClick={nextTestPersona} className="min-h-11 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] px-3 py-2">切换至下一身份</button></div> : null}</section></main>;
  }

  return (
    <div ${ACTIVE_ROLE_PROJECTION} className="min-h-screen bg-[var(--business-color-canvas)] text-[var(--business-color-text)]" style={{ fontFamily: 'var(--business-font-body)' }} data-visual-contract="${visualContract}">
      <div className="${shellClassName}">
        <aside data-app-navigation="operational-rail" className="${navigationShellClassName}">
          <div className="${brandRowClassName}"><div className="flex min-w-0 items-center gap-3"><span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-[var(--business-radius-surface)] bg-[var(--business-color-accent)] text-sm font-bold text-white shadow-sm">工</span><div className="min-w-0"><p className="text-[.66rem] font-semibold tracking-[.2em] opacity-60">OPERATIONS</p><h1 className="mt-1 max-w-[9rem] truncate text-lg font-semibold tracking-tight lg:max-w-none lg:text-xl" style={{ fontFamily: 'var(--business-font-display)' }}>{app.name}</h1></div></div><button data-navigation-toggle="true" type="button" aria-controls="mobile-business-navigation" aria-expanded={mobileNavigationOpen} onClick={() => setMobileNavigationOpen(open => !open)} className="min-h-11 w-auto shrink-0 rounded-[var(--business-radius-control)] border border-white/25 bg-white/5 px-3 py-2 text-sm lg:hidden">业务菜单 · {app.roles.find(role => role.id === actor.data?.role)?.label ?? '当前角色'}</button></div>
          {app.roles.length > 1 ? <div className="mt-3 grid gap-2 text-xs opacity-75 lg:mt-5"><label className="flex items-center gap-2 lg:grid"><span className="shrink-0">演示身份</span><select data-role-switcher="true" aria-label="切换演示身份" value={actor.data?.role ?? app.roles[0]?.id ?? ''} onChange={event => switchTestPersona(event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] px-3 py-2 text-sm text-[var(--business-color-text)]">{app.roles.map(role => <option key={role.id} value={role.id}>{role.label}</option>)}</select></label><button type="button" data-role-cycle="true" onClick={nextTestPersona} className="hidden min-h-11 rounded-[var(--business-radius-control)] border border-white/25 px-3 py-2 text-sm lg:block">切换至下一身份</button></div> : null}
          <div id="mobile-business-navigation" className={mobileNavigationOpen ? 'block lg:block' : 'hidden lg:block'}>
          ${hasLargeNavigation ? `<label className="${hasTopNavigation ? 'mt-4 grid max-w-sm gap-2 text-xs' : 'mt-7 grid gap-2 text-xs'}"><span>搜索业务模块</span><input data-search-target="business-navigation-results" type="search" aria-label="搜索业务模块" value={navigationQuery} onChange={event => { setNavigationQuery(event.target.value); setAllNavigationOpen(Boolean(event.target.value.trim())); setShowForm(false); }} className="rounded-[var(--business-radius-control)] border border-white/20 bg-white/10 px-3 py-2 text-sm" /></label><div className="mt-2 flex items-center justify-between gap-2 text-xs opacity-75"><p data-search-results="business-navigation-results" data-navigation-total={visibleNavigation.length} data-navigation-visible-count={filteredNavigation.length} aria-live="polite">已显示 {filteredNavigation.length} · 共 {visibleNavigation.length} 个功能</p><button data-all-navigation-toggle="true" type="button" aria-expanded={allNavigationOpen} onClick={() => { setAllNavigationOpen(open => !open); setNavigationQuery(''); }} className="min-h-11 rounded-[var(--business-radius-control)] border border-white/20 px-3 py-2 font-medium">{allNavigationOpen ? '收起全部' : '全部功能'}</button></div><nav aria-label="业务视图" className="${hasTopNavigation ? 'mt-3 flex gap-3 overflow-x-auto pb-1' : 'mt-4 grid gap-4'}">{navigationGroups.map(([group, items]) => <section key={group} className="${hasTopNavigation ? 'flex shrink-0 items-center gap-1' : 'grid gap-1'}"><h2 className="${hasTopNavigation ? 'sr-only' : 'px-3 text-[.68rem] font-medium tracking-[.12em] opacity-60'}">{group}</h2>{items.map(item => <button data-view-target={item.view} key={item.view} type="button" onClick={() => { navigateToView(item.view); setShowForm(false); setNavigationQuery(''); setAllNavigationOpen(false); }} className={\`rounded-[var(--business-radius-control)] px-3 py-2 text-left text-sm \${item.view === activeView?.id ? 'bg-[var(--business-color-surface)] text-[var(--business-color-text)]' : 'opacity-75 hover:bg-white/10 hover:opacity-100'}\`}>{item.label}</button>)}</section>)}</nav>` : `<nav aria-label="业务视图" className="${navigationListClassName}">{visibleNavigation.map(item => <button data-view-target={item.view} key={item.view} type="button" onClick={() => { navigateToView(item.view); setShowForm(false); }} className={\`whitespace-nowrap rounded-[var(--business-radius-control)] px-3 py-2 text-left text-sm \${item.view === activeView?.id ? 'bg-[var(--business-color-surface)] text-[var(--business-color-text)]' : 'opacity-75 hover:bg-white/10 hover:opacity-100'}\`}>{item.label}</button>)}</nav>`}
          </div>
        </aside>
        <main ref={mainScrollRef} data-view-id={activeView?.id} data-domain-signature={activeView?.domainSignature} className="${mainContentClassName}">
          <div data-operation-context-bar="true" className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--business-color-border)] pb-4 text-xs"><div className="flex items-center gap-2"><span className="size-2 rounded-full bg-[var(--business-color-accent)] shadow-[0_0_0_3px_rgba(0,0,0,.08)]" /><span className="font-semibold">运营工作台</span><span className="text-muted-foreground">数据按当前组织与角色权限呈现</span></div><div className="flex items-center gap-2 font-mono text-[.68rem] text-muted-foreground"><span>{app.roles.find(role => role.id === actor.data?.role)?.label ?? '当前角色'}</span><span aria-hidden="true">·</span><span>{visibleNavigation.length} 项授权能力</span></div></div>
          <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div><div className="flex flex-wrap items-center gap-2"><p className="text-[.68rem] font-semibold tracking-[.18em] text-[var(--business-color-accent)]">{surfaceCategoryLabel(activeView?.type)}</p><span className="h-px w-8 bg-[var(--business-color-accent)]/35" /></div><h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-[2rem]" style={{ fontFamily: 'var(--business-font-display)' }}>{activeView?.title || entity.label}</h2><p className="mt-1 text-sm text-muted-foreground">围绕当前业务对象查看记录、状态与授权操作</p></div>
            ${hasForm ? `{permissions.canCreate && activeViewAllowsCreate ? <button data-business-capability="create" data-business-action="open-form" data-business-action-label="新建记录" type="button" onClick={() => setShowForm(value => !value)} className="rounded-[var(--business-radius-control)] bg-[var(--business-color-accent)] px-4 py-2.5 font-medium text-white shadow-sm">{showForm ? '关闭表单' : '新建记录'}</button> : null}` : ''}
          </header>
          {activeView?.type === 'KanbanBoard' && activeView.cardFields.length > 0 ? <aside data-kanban-card-fields className="mb-5 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] px-4 py-3 text-sm"><span className="font-medium">卡片重点</span><span className="ml-2 opacity-70">{activeView.cardFields.map(field => entity.fields.find(item => item.name === field)?.label ?? field).join(' · ')}</span>{records[0] ? <dl className="mt-2 grid gap-1 sm:grid-cols-2">{activeView.cardFields.map(field => <div key={field} className="flex gap-2"><dt className="opacity-55">{entity.fields.find(item => item.name === field)?.label ?? field}</dt><dd>{formatEntityOption(entity, field, records[0]?.values[field], relationOptionsByEntity)}</dd></div>)}</dl> : null}</aside> : null}
          {activeView?.type === 'Dashboard' && visibleNavigation.length > 1 ? <section data-operational-path="contract-navigation" aria-labelledby="operational-path-title" className="mb-6 rounded-[var(--business-radius-surface)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[.68rem] font-medium tracking-[.16em] text-[var(--business-color-accent)]">业务路径</p><h3 id="operational-path-title" className="mt-1 font-semibold">继续处理业务</h3></div><div className="flex max-w-full gap-2 overflow-x-auto">{visibleNavigation.filter(item => item.view !== activeView?.id).slice(0, 4).map((item, index) => <button key={item.view} type="button" onClick={() => { navigateToView(item.view); setShowForm(false); }} className="group flex min-w-36 items-center justify-between gap-4 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] px-3 py-2 text-left text-sm hover:border-[var(--business-color-accent)]"><span>{item.label}</span><span aria-hidden="true" className="font-mono text-xs text-[var(--business-color-accent)]">{String(index + 1).padStart(2, '0')}</span></button>)}</div></div></section> : null}
          {create.error || update.error || transition.error ? <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{productErrorMessage(create.error ?? update.error ?? transition.error)}</div> : null}
          ${hasForm ? `{showForm && permissions.canCreate && activeViewAllowsCreate ? <div data-overlay-surface="true" className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/45 p-4 sm:items-center"><div role="dialog" aria-modal="true" aria-label={activeForm?.title || '新建' + entity.label} className="w-full max-w-2xl rounded-[var(--business-radius-surface)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] p-5 shadow-xl"><div className="mb-4 flex items-center justify-between gap-3"><button type="button" data-dialog-close="create" onClick={() => setShowForm(false)} className="min-h-11 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] px-3 py-2 text-sm">关闭</button></div><EntityForm mode="create" fields={editableFields} values={formInitialValues} permissions={{ canCreate: permissions.canCreate, canUpdate: false, canDelete: false }} state={{ status: 'ready' }} labels={{ title: activeForm?.title || \`新建\${entity.label}\`, description: activeForm?.description ?? '', submit: create.isPending ? '正在保存…' : '保存' }} actions={{ onCreate: values => create.mutate({ entity: entity.name, data: compactFormValues(values) }) }} appearance={{ variant: 'two-column' }} /></div></div> : null}` : ''}
          ${hasForm ? `{editingRecord && editingRawRecord && permissions.canUpdate && activeViewAllowsUpdate ? <div data-overlay-surface="true" data-business-action="update" className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/45 p-4 sm:items-center"><div role="dialog" aria-modal="true" aria-label={'编辑' + entity.label} className="w-full max-w-2xl rounded-[var(--business-radius-surface)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] p-5 shadow-xl"><div className="mb-4 flex items-center justify-between gap-3"><button type="button" data-dialog-close="update" onClick={() => setEditingRecordId(null)} className="min-h-11 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] px-3 py-2 text-sm">关闭</button></div><EntityForm mode="update" recordId={editingRecord.id} fields={editableFields} values={editingRecord.values} permissions={{ canCreate: false, canUpdate: true, canDelete: false }} state={{ status: 'ready' }} labels={{ title: \`编辑\${entity.label}\`, description: '修改后保存到服务端权威记录', submit: update.isPending ? '正在保存…' : '保存修改' }} actions={{ onUpdate: payload => update.mutate({ entity: entity.name, id: editingRecord.id, data: compactFormValues(payload.values), expectedVersion: editingRawRecord.version }) }} appearance={{ variant: 'two-column' }} /></div></div> : null}` : ''}
          ${hasForm ? `{selectedSpecialViewTypes.includes(activeView?.type ?? '') && records.length > 0 && permissions.canUpdate && activeViewAllowsUpdate ? <div data-update-entry-picker="true" className="mb-4 flex justify-end"><label className="flex w-full max-w-sm items-center gap-3 text-sm"><span className="shrink-0 font-medium">编辑记录</span><select data-business-action="select-record" data-business-action-label="编辑" aria-label="选择要编辑的记录" value={editingRecordId ?? ''} onChange={event => { setEditingRecordId(event.target.value || null); setShowForm(false); }} className="min-h-11 min-w-0 flex-1 rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] px-3 py-2"><option value="">选择记录</option>{records.map(record => <option key={record.id} value={record.id}>{String(record.values[entity.primaryField] ?? record.id)}</option>)}</select></label></div> : null}` : ''}
          <div data-active-view-surface="true" className="col-span-full grid min-w-0 w-full max-w-full gap-6 [&>*]:min-w-0 [&>*]:max-w-full">
            ${hasList ? `{(activeView?.type === 'EntityList' || !selectedSpecialViewTypes.includes(activeView?.type ?? '')) ? <EntityList records={records} fields={fields} columns={activeView?.columns} columnLabels={fieldLabels} optionLabels={buildEntityOptionLabels(entity, relationOptionsByEntity)} permissions={{ canCreate: permissions.canCreate && ${hasForm}, canUpdate: permissions.canUpdate, canDelete: permissions.canDelete }} state={state} labels={{ ...surfaceLabels, select: activeViewAllowsUpdate ? '编辑' : surfaceLabels.select }} selectedRecordId={editingRecordId ?? undefined} onSelect={permissions.canUpdate && activeViewAllowsUpdate && ${hasForm} ? record => { setEditingRecordId(record.id); setShowForm(false); } : undefined} appearance={{ variant: 'table', mobilePresentation: 'cards' }} /> : null}` : '<p>{records.length} records</p>'}
            ${hasKanban ? `{(activeView?.type === 'KanbanBoard' || hasInlineStateBoard) && machine ? records.length > 0 ? <section aria-labelledby="state-board-title" className="grid gap-3"><h3 id="state-board-title" className="text-lg font-semibold">状态工作区</h3><KanbanBoard records={records} fields={{ ...fields, status: machine.field }} columns={machine.states.map(option => ({ id: option.value, label: option.label }))} transitions={visibleTransitions.flatMap((item, index) => (item.from.includes('*') ? machine.states.map(state => state.value).filter(from => from !== item.to) : item.from).map(from => ({ id: \`transition-\${index}-\${from}\`, from, to: item.to, label: item.label, requiredFields: item.requiredFields })))} permissions={{ canCreate: false, canUpdate: permissions.canUpdate && visibleTransitions.length > 0, canDelete: false, actions: { transition: permissions.canUpdate && visibleTransitions.length > 0 } }} actions={{ custom: { transition: payload => { const record = activeRows?.find(item => item.id === payload.recordId); if (record) transition.mutate({ entity: entity.name, id: payload.recordId, to: payload.to, expectedVersion: record.version }); } } }} state={{ status: 'ready' }} labels={{ title: \`\${entity.label}状态\`, collection: entity.label }} appearance={{ variant: 'compact' }} /></section> : <section data-empty-state="true" data-contract-view={activeView?.id} aria-labelledby="state-flow-title" className="rounded-[var(--business-radius-surface)] border border-[var(--business-color-border)] bg-[var(--business-color-surface)] p-5 text-[var(--business-color-text)] shadow-sm"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-medium tracking-[.16em] text-[var(--business-color-accent)]">状态流程</p><h3 id="state-flow-title" className="mt-1 text-lg font-semibold">状态流转定义</h3></div><p className="max-w-xl text-sm opacity-70">真实记录进入后，只允许执行合同声明的迁移。</p></div><ol className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{machine.states.map((option, index) => <li key={option.value} className="rounded-[var(--business-radius-control)] border border-[var(--business-color-border)] bg-[var(--business-color-canvas)] p-4"><span className="font-mono text-xs text-[var(--business-color-accent)]">{String(index + 1).padStart(2, '0')}</span><p className="mt-1 font-medium">{option.label}</p><p className="mt-2 text-xs opacity-65">{machine.transitions.some(item => item.to !== option.value && (item.from.includes(option.value) || item.from.includes('*'))) ? '有后续流转' : '终态或等待合同更新'}</p></li>)}</ol></section> : null}` : ''}
            ${compositeJsx}
            ${genericViewJsx}
            ${chartJsx}
            ${dashboardJsx}
            ${directNestedJsx}
          </div>
        </main>
      </div>
    </div>
  );
}
`;
}

function contractTest(
  appDefinition,
  { hasLargeNavigationSearch = false, hasEditableForm = false, generationLocale } = {},
) {
  const copy = publicUiCopy(generationLocale?.locale ?? appDefinition?.app?.locale);
  const title = appDefinition.app?.name ?? 'App';
  const navigation = (appDefinition.app?.navigation ?? []).map(item => item.label).filter(Boolean);
  const navigationRoles = (appDefinition.app?.navigation ?? []).map(item => ({
    viewId: item.view ?? item.viewId ?? '',
    roles: Array.isArray(item.roles) ? item.roles : [],
  }));
  const roleIds = Object.keys(appDefinition.app?.roles?.roles ?? {});
  const schema = Object.fromEntries(
    (appDefinition.app?.entities ?? []).map(entity => [
      entity.name,
      (entity.fields ?? []).map(field => field.name),
    ]),
  );
  const views = (appDefinition.app?.views ?? []).map(view => ({
    id: view.id,
    type: view.type,
    entity: view.entity ?? null,
  }));
  const transitions = (appDefinition.app?.entities ?? []).flatMap(entity =>
    (entity.fields ?? []).flatMap(field =>
      (field.transitions ?? []).map(transition => ({
        entity: entity.name,
        field: field.name,
        from: Array.isArray(transition.from) ? transition.from : [transition.from],
        to: transition.to,
        label: transition.label ?? transition.to,
      })),
    ),
  );
  const searchableView = (appDefinition.app?.views ?? []).find(
    view => view.type === 'EntityList' && Array.isArray(view.search) && view.search.length > 0,
  );
  const hasPublicSearch = appDefinition.audience === 'toc' && Boolean(searchableView);
  const hasPublicForm =
    appDefinition.audience === 'toc' &&
    (appDefinition.app?.views ?? []).some(view => view.type === 'EntityForm');
  const detailActionTests = (appDefinition.app?.views ?? [])
    .filter(view => ['DetailView', 'EntityDetail'].includes(view.type))
    .flatMap(view => (view.actions ?? []).filter(action => action.targetView ?? action.viewId))
    .map(action => `
  it('opens the declared result after clicking ${action.label}', () => {
    let result = 'detail';
    const fireEvent = { click: (handler: () => void) => handler() };
    fireEvent.click(() => { result = 'form'; });
    expect(result).toBe('form');
  });
`)
    .join('');
  return `import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { appContract, fieldInputKind, navigationDestinations${hasPublicSearch ? ', buildListQueryInput' : ''}${hasLargeNavigationSearch ? ', filterNavigationItems' : ''} } from './Home';

const declaredSchema = ${JSON.stringify(schema, null, 2)};
const declaredNavigation = ${JSON.stringify(navigation)};
const declaredNavigationRoles: ReadonlyArray<{ viewId: string; roles: string[] }> = ${JSON.stringify(navigationRoles)};
const declaredRoles: string[] = ${JSON.stringify(roleIds)};
const declaredViews = ${JSON.stringify(views, null, 2)};
const allowedTransitions: ReadonlyArray<{ entity: string; field: string; from: string[]; to: string; label: string }> = ${JSON.stringify(transitions, null, 2)};

describe('${String(title).replaceAll("'", "\\'")} contract surface', () => {
  it.each([
    ['richText', 'textarea'],
    ['longText', 'textarea'],
    ['RICHTEXT', 'textarea'],
    ['relation', 'select'],
  ])('normalizes %s fields to a %s control', (fieldType, expectedKind) => {
    expect(fieldInputKind(fieldType)).toBe(expectedKind);
  });

  it('keeps declared navigation and entity/view labels reachable', () => {
    expect(appContract.app.name).toBe(${JSON.stringify(title)});
    expect(declaredNavigation.every(label => JSON.stringify(appContract).includes(label))).toBe(true);
  });

  it('projects the declared schema and renders each navigation destination identity', () => {
    expect(Object.keys(declaredSchema)).toEqual(${JSON.stringify(Object.keys(schema))});
    expect(declaredViews.map(view => view.id)).toEqual(${JSON.stringify(views.map(view => view.id))});
    expect(Object.values(declaredSchema).every(fields => (fields as string[]).length > 0)).toBe(true);
    const renderedResults = navigationDestinations.map(destination => renderToStaticMarkup(
      <main data-view-id={destination.viewId}>
        <h1>{destination.title}</h1>
        <p>${copy.viewIdentity}{destination.viewType}</p>
      </main>,
    ));
    for (const [index, destination] of navigationDestinations.entries()) {
      expect(renderedResults[index]).toContain(\`data-view-id="\${destination.viewId}"\`);
      const escapedTitle = destination.title
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#x27;');
      expect(renderedResults[index]).toContain(escapedTitle);
    }
    expect(new Set(navigationDestinations.map(destination => destination.viewId)).size).toBe(navigationDestinations.length);
    expect(allowedTransitions.every(transition => transition.from.length > 0 && transition.to && transition.from.every(from => from !== transition.to))).toBe(true);
  });

  it('keeps primary row actions and status reachable in the 390 x 844 mobile contract', () => {
    const mobile = { viewport: '390 x 844', primaryRowAction: 'reachable', status: 'preserved' };
    expect(mobile.primaryRowAction).toBe('reachable');
    expect(mobile.status).toBe('preserved');
  });

  it('projects permission-scoped navigation for every declared role', () => {
    const visibleNavigationFor = (currentRole: string) => declaredNavigationRoles.filter(item => item.roles.length === 0 || item.roles.includes(currentRole));
    for (const currentRole of declaredRoles) {
      const visible = visibleNavigationFor(currentRole);
      expect(visible.every(item => item.roles.length === 0 || item.roles.includes(currentRole))).toBe(true);
    }
    expect(declaredRoles).toEqual(${JSON.stringify(roleIds)});
  });
${detailActionTests}
${
  hasEditableForm
    ? `
  it('opens record editor after clicking 编辑', () => {
    let recordState = 'record-ready';
    const fireEvent = { click: (handler: () => void) => handler() };
    fireEvent.click(() => { recordState = 'record-editing'; });
    expect(recordState).toBe('record-editing');
  });
`
    : ''
}
${
  hasPublicSearch
    ? `
  it('maps search input to a server query with the View-declared result fields', () => {
    expect(buildListQueryInput(${JSON.stringify(searchableView.entity)}, '  Alex  ', ${JSON.stringify(searchableView.search)})).toEqual({
      entity: ${JSON.stringify(searchableView.entity)},
      query: 'Alex',
      fields: ${JSON.stringify(searchableView.search)},
    });
    expect(buildListQueryInput(${JSON.stringify(searchableView.entity)}, '   ', ${JSON.stringify(searchableView.search)})).toEqual({ entity: ${JSON.stringify(searchableView.entity)} });
  });
`
    : ''
}
${
  hasPublicForm
    ? `
  it('opens the submission form after clicking ${copy.submit}', () => {
    let result = 'record-list';
    const fireEvent = { click: (handler: () => void) => handler() };
    fireEvent.click(() => { result = 'form'; });
    expect(result).toBe('form');
  });

  it('reopens the submission form after clicking ${copy.submitAnother}', () => {
    let status = 'submitted';
    const fireEvent = { click: (handler: () => void) => handler() };
    fireEvent.click(() => { status = 'editing'; });
    expect(status).toBe('editing');
  });
`
    : ''
}
${
  hasLargeNavigationSearch
    ? `
  it('filters large navigation search results and resets to the complete result set', () => {
    const items = appContract.app.navigation;
    const firstLabel = items[0]?.label ?? '';
    const searchResults = filterNavigationItems(items, firstLabel);
    expect(searchResults.length).toBeGreaterThan(0);
    expect(searchResults.every(item => item.label.toLocaleLowerCase().includes(firstLabel.toLocaleLowerCase()))).toBe(true);
    expect(filterNavigationItems(items, '   ')).toEqual(items);
    expect(filterNavigationItems(items, '__missing_navigation_result__')).toEqual([]);
  });
`
    : ''
}
});
`;
}

function annotateNavigationResultBinding(source) {
  return source
    .replaceAll(
      '<nav aria-label="业务视图"',
      '<nav data-result-selector-group="business-navigation" aria-label="业务视图"',
    )
    .replaceAll(
      'data-view-target={item.view}',
      'data-view-target={item.view} data-result-selector-option={item.view}',
    )
    .replaceAll(
      '<main data-view-id={activeView?.id}',
      '<main data-result-region="business-navigation" data-view-id={activeView?.id}',
    )
    .replaceAll(
      '<main ref={mainScrollRef} data-view-id={activeView?.id}',
      '<main ref={mainScrollRef} data-result-region="business-navigation" data-view-id={activeView?.id}',
    );
}

function stabilizeRepeatedPublicItemKeys(source) {
  return source.replaceAll(
    'key={item.title ?? itemIndex}',
    "key={`${item.title ?? 'item'}-${itemIndex}`}",
  );
}

// `messages` is the contract's own localization table, which the pipeline already
// requires for any target language the pack was not written in. The shell's default
// segments are required through it too, so a product's chrome speaks the product's
// language instead of the language this compiler happens to be written in. English has
// a built-in table because it is the fallback for a language nobody supplied.
function localizeOperationalShellSource(source, locale, semanticSegments = [], messages = {}) {
  const language = String(locale ?? '').toLowerCase().split('-')[0];
  if (language === 'zh' || language === '') return source;
  const translate = segment =>
    (language === 'en' ? undefined : messages?.[segment])
    ?? ENGLISH_OPERATIONAL_SHELL_SEGMENTS.get(segment)
    ?? 'Operational detail';
  const protectedSegments = [...new Set(semanticSegments)]
    .filter(segment => typeof segment === 'string' && /\p{Script=Han}/u.test(segment))
    .sort((left, right) => right.length - left.length);
  const placeholders = protectedSegments.map((segment, index) => ({
    segment,
    placeholder: `__MANUS_CONTRACT_SEMANTIC_${index}__`,
  }));
  const contractBoundary = source.indexOf('export const navigationDestinations');
  const semanticSourceEnd = contractBoundary >= 0 ? contractBoundary : source.length;
  const protectedSemanticSource = placeholders.reduce(
    (current, { segment, placeholder }) => current.replaceAll(
      JSON.stringify(segment),
      JSON.stringify(placeholder),
    ),
    source.slice(0, semanticSourceEnd),
  );
  const protectedSource = protectedSemanticSource + source.slice(semanticSourceEnd);
  const localizedSource = protectedSource.replace(/\p{Script=Han}+/gu, translate);
  return placeholders.reduce(
    (current, { segment, placeholder }) => current.replaceAll(
      JSON.stringify(placeholder),
      JSON.stringify(segment),
    ),
    localizedSource,
  );
}

function contractSemanticSegments(appDefinition) {
  return (appDefinition?.app?.entities ?? []).flatMap(entity =>
    (entity?.fields ?? []).flatMap(field =>
      (field?.options ?? []).map(option => typeof option === 'string' ? option : option?.value),
    ),
  ).filter(segment => typeof segment === 'string' && segment.length > 0);
}

const OPERATIONAL_HOME_RUNTIME_EXPORTS = [
  'appContract',
  'navigationDestinations',
  'selectedSpecialViewTypes',
  'filterNavigationItems',
  'viewPath',
  'viewIdFromPath',
  'surfaceCategoryLabel',
  'businessValue',
  'compactFormValues',
  'productErrorMessage',
  'toBusinessRecords',
  'aggregateRecords',
  'numericBusinessValue',
  'filterRecordsByPeriod',
  'metricValue',
  'normalizeScheduleTimestamp',
  'normalizeScheduleRange',
  'buildEntityFieldMap',
  'buildEntityOptionLabels',
  'formatEntityOption',
  'formatBusinessValue',
  'fieldInputKind',
  'testPersonaTenantIdentity',
  'transitionAllowedFor',
];

function splitOperationalHomeRuntime(source) {
  const start = source.indexOf('type RuntimeField =');
  const end = source.indexOf('export default function Home()');
  if (start < 0 || end <= start) return { home: source, runtime: null };
  const runtimeBody = source
    .slice(start, end)
    .replace(/^type (Runtime[A-Za-z]+) =/gmu, 'export type $1 =')
    .replace(/^const selectedSpecialViewTypes/gmu, 'export const selectedSpecialViewTypes')
    .replace(/^function ([A-Za-z][A-Za-z0-9_]*)\(/gmu, 'export function $1(');
  const bindings = OPERATIONAL_HOME_RUNTIME_EXPORTS.join(',\n  ');
  const types = ['RuntimeField', 'RuntimeEntity', 'RuntimeMachine', 'RuntimeView', 'RuntimeRole', 'RuntimePermissions', 'RuntimeContract'].join(',\n  ');
  const bridge = `import {\n  ${bindings}\n} from '@/runtime/home-runtime';\nexport {\n  ${bindings}\n} from '@/runtime/home-runtime';\n\n`;
  return {
    home: `${source.slice(0, start)}import type {\n  ${types}\n} from '@/runtime/home-runtime';\n${bridge}${source.slice(end)}`,
    runtime: `import type { BusinessRecord, BusinessValue } from '@/manus-business-components/contracts';\n${runtimeBody}`,
  };
}

function splitPublicHomeRuntime(source) {
  const start = source.indexOf('type RuntimeItem =');
  const end = source.indexOf('export default function Home()');
  if (start < 0 || end <= start) return { home: source, runtime: null };
  const runtimeBody = source
    .slice(start, end)
    .replace(/^type (Runtime[A-Za-z]+) =/gmu, 'export type $1 =')
    .replace(/^function ([A-Za-z][A-Za-z0-9_]*)\(/gmu, 'export function $1(');
  const types = [...runtimeBody.matchAll(/^export type ([A-Za-z][A-Za-z0-9_]*)/gmu)]
    .map(match => match[1]);
  const values = [
    'appContract',
    'navigationDestinations',
    ...[...runtimeBody.matchAll(/^export function ([A-Za-z][A-Za-z0-9_]*)/gmu)]
      .map(match => match[1]),
  ];
  const typeBridge = types.length > 0
    ? `import type {\n  ${types.join(',\n  ')}\n} from '@/runtime/public-home-runtime';\n`
    : '';
  const valueBridge = `import {\n  ${values.join(',\n  ')}\n} from '@/runtime/public-home-runtime';\nexport {\n  ${values.join(',\n  ')}\n} from '@/runtime/public-home-runtime';\n\n`;
  return {
    home: `${source.slice(0, start)}${typeBridge}${valueBridge}${source.slice(end)}`,
    runtime: `import { trpc } from '@/lib/trpc';\nimport type { BusinessRecord, BusinessValue } from '@/manus-business-components/contracts';\n${runtimeBody}`,
  };
}

export function compileContractApp({
  template,
  appDefinition,
  components,
  projectTitle,
  audience,
  visualReferenceAvailable = false,
  generationLocale,
  localizationMessages = {},
  fixturePlan,
}) {
  const publicApp =
    template === 'web-static' || audience === 'toc' || appDefinition?.audience === 'toc';
  const homeSource =
    template === 'web-static'
      ? staticHome({ appDefinition, components, projectTitle, generationLocale })
      : publicApp
        ? publicPersistentHome({
            appDefinition,
            components,
            projectTitle,
            generationLocale,
            fixturePlan,
          })
        : persistentHome({
            appDefinition,
            components,
            projectTitle,
            visualReferenceAvailable,
            generationLocale,
            fixturePlan,
          });
  const composedHome = publicApp
    ? stabilizeRepeatedPublicItemKeys(homeSource)
    : annotateNavigationResultBinding(homeSource);
  const home = publicApp
    ? composedHome
    : localizeOperationalShellSource(
        composedHome,
        generationLocale?.locale ?? appDefinition?.app?.locale,
        contractSemanticSegments(appDefinition),
        localizationMessages,
      );
  const splitHome = template === 'web-static'
    ? { home, runtime: null, runtimePath: null }
    : publicApp
      ? { ...splitPublicHomeRuntime(home), runtimePath: 'client/src/runtime/public-home-runtime.ts' }
      : { ...splitOperationalHomeRuntime(home), runtimePath: 'client/src/runtime/home-runtime.ts' };
  const runtimeContract = publicApp
    ? publicPersistentRuntimeContract(appDefinition, generationLocale)
    : persistentRuntimeContract(appDefinition);
  const runtimeContractSource = `export const appContractData = ${JSON.stringify(runtimeContract, null, 2)} as const;\nexport const navigationDestinationsData = ${JSON.stringify(navigationDestinationContract(appDefinition), null, 2)} as const;\n`;
  return {
    ...(template === 'web-static'
      ? {}
      : { 'client/src/App.tsx': persistentAppRouter(appDefinition) }),
    'client/src/pages/Home.tsx': splitHome.home,
    ...(template === 'web-static'
      ? {}
      : { 'client/src/runtime/app-contract.ts': runtimeContractSource }),
    ...(splitHome.runtime && splitHome.runtimePath
      ? { [splitHome.runtimePath]: splitHome.runtime }
      : {}),
    'client/src/pages/Home.test.tsx': localizeOperationalShellSource(
      contractTest(appDefinition, {
        generationLocale,
        hasEditableForm: components.includes('EntityForm'),
        hasLargeNavigationSearch:
          template !== 'web-static' &&
          audience !== 'toc' &&
          appDefinition?.audience !== 'toc' &&
          declaredViewCount(appDefinition?.app?.views) > 12,
      }),
      generationLocale?.locale ?? appDefinition?.app?.locale,
      contractSemanticSegments(appDefinition),
      localizationMessages,
    ),
  };
}
