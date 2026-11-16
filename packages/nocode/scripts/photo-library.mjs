// A subject-tagged photograph index, resolved offline so the runtime stays a model-free
// 80-second path.
//
// The question this answers: `forge fixtures --apply` must put *something* in every
// `image` field, and the three honest options are a broken URL (what this shipped —
// a fabricated `photo-<fieldname>-record-1` path that returns 404 while passing every
// gate, because the gate's own text says it tolerates the host being unreachable), a
// real photograph of the wrong subject (a clothing store on a pet-boarding site, seen
// in a real run), or a model call per app. This is the fourth: the *matching* is done
// here, once, offline; the run only does a lookup.
//
// What it is not: art direction, or a claim that a keyword match understands the
// business. `dish`/`菜品` finding a plate of food is a lookup, not a judgment, and an
// entity whose label matches nothing gets a deliberately neutral picture rather than a
// confidently wrong one — a texture reads as "placeholder", a clothing store on a pet
// site reads as "wrong". That asymmetry is the whole design: an unmatched subject must
// degrade to something that asserts nothing.
//
// Every id below was checked with a real request (HTTP 200) rather than assumed; the
// `verify` export re-checks them, and `nocode precompute` records the result.

// Keys are matched against an entity's label, its name, and the image field's own label,
// lowercased. Chinese and English both, because a generated app's labels are in the
// product's own language and the entity `name` is always English.
//
// `weak` names the keys in a tag that describe a *setting* rather than an industry —
// 店, 课, 办公, `store`, `class`. Every product has some of them, so a weak key must
// never outrank the product's own subject; see `photosFor` for the resolution order and
// the run that made this necessary.
export const PHOTO_TAGS = [
  // 身体艺术。声明在最前面,和咖啡那条同一个理由:这是产品自己的主题词,不能被下面任何
  // 「店/课/预约/作品」之类的场所词抢走 —— 一家纹身工作室同时命中 店 和 预约。
  //
  // 这一条是从一次真实交付倒推出来的。一个纹身模拟与预约产品,`纹身作品` 匹配不到任何键,
  // 按本文件的设计回落到「中性」图,而中性图是一张男性肖像:目录里「黑灰玫瑰臂环」被画成
  // 一张人脸,叠加出来的构图是人像叠人像。验收按这个打分时,读者根本无从判断纹身图案的
  // 复杂度 —— 而这正是这类产品唯一的业务价值。
  //
  // 「中性优于错误」这条设计前提在这里不成立:对一个纹身目录,人像不是中性的,是错的。
  // 修法不是改回落规则,是把这个主题补进表里 —— 这张表本来就是为按行业扩展而写的。
  //
  // 八个 id 都用 `verifyPhotos` 的同一个请求逐个验过 200(2026-09-05),主题肉眼确认:
  // 上臂满花、颈部曼陀罗、纹身机作业、器械托盘、黑白工作照。
  { keys: ['纹身', '刺青', '文身', '身体艺术', '纹身师', '纹身作品', '图案',
    'tattoo', 'tattoos', 'tattooing', 'tattooist', 'body art', 'ink', 'flash'],
  photos: ['photo-1562379825-415aea84ebcf', 'photo-1568515045052-f9a854d70bfd',
    'photo-1552627019-947c3789ffb5', 'photo-1583213261205-63258746ed4c',
    'photo-1565058379802-bbe93b2f703a', 'photo-1597852075234-fd721ac361d3',
    'photo-1605647533135-51b5906087d0', 'photo-1586243287039-23f4c8e2e7ab'] },
  // Declared before 菜/餐/食 and before 商品/店: a coffee product's own words are the most
  // specific thing on the page, and the tags below would otherwise take it — 门店 to a
  // clothing rack, 冲煮课程 to a lecture hall. Both measured, on one run.
  { keys: ['咖啡', '拿铁', '手冲', '冲煮', '杯测', '烘豆', '浓缩', '茶饮', '奶茶', '饮品',
    'coffee', 'espresso', 'latte', 'cafe', 'barista', 'brew', 'roastery', 'beverage'],
  photos: ['photo-1447933601403-0c6688de566e', 'photo-1511920170033-f8396924c348',
    'photo-1512568400610-62da28bc8a13', 'photo-1497515114629-f71d768fd07c',
    'photo-1553292218-4892c2e7e1ae', 'photo-1607681034540-2c46cc71896d',
    'photo-1509042239860-f550ce710b93', 'photo-1495474472287-4d71bcdd2085'] },
  // Deliberately not keyed on 烘焙: it is the word for roasting coffee as well as for
  // baking, and the tag above is the one a 烘焙所 selling beans wants. The keys here are
  // the ones only a bakery uses.
  { keys: ['面包', '糕点', '蛋糕', '甜点', '甜品', '点心', '烘焙坊',
    'bakery', 'pastry', 'bread', 'cake', 'dessert', 'patisserie'],
  photos: ['photo-1608198093002-ad4e005484ec', 'photo-1568254183919-78a4f43a2877',
    'photo-1583338917451-face2751d8d5', 'photo-1534432182912-63863115e106',
    'photo-1483695028939-5bb13f8648b0', 'photo-1546237769-6f84ec1a512a',
    'photo-1604908552986-eb22824b2150', 'photo-1571157577110-493b325fdd3d'] },
  { keys: ['宠物', '寵物', '狗', '猫', 'pet', 'dog', 'cat', 'animal', 'kennel', 'boarding', '寄养', '寄養', '托管'],
    photos: ['photo-1548199973-03cce0bbc87b', 'photo-1450778869180-41d0601e046e',
      'photo-1425082661705-1834bfd09dca', 'photo-1530281700549-e82e7bf110d6',
      'photo-1561037404-61cd46aa615b', 'photo-1537151608828-ea2b11777ee8',
      'photo-1517423440428-a5a00ad493e8'] },
  { keys: ['潜水', '潛水', '自由潜', '自由潛', '水下', '海洋', 'freediving', 'free diving', 'scuba', 'diving', 'underwater'],
    photos: ['photo-1544551763-46a013bb70d5', 'photo-1530053969600-caed2596d242',
      'photo-1551244072-5d12893278ab', 'photo-1583212292454-1fe6229603b7', 'photo-1517627043994-b991abb62fc8',
      'photo-1549074862-6173e20d02a8', 'photo-1570367364062-4ab01ebf0954', 'photo-1595323397978-65433d24fc23',
      'photo-1586508577428-120d6b072945'] },
  // Single 餐/食 are morphemes, not subjects: 考证套餐 contains 餐 and illustrated a
  // freediving course with a restaurant table. Use food phrases that actually name the
  // subject; 菜 stays because 菜品/菜单 are themselves the domain vocabulary this tag is
  // meant to recognize.
  { keys: ['菜', '餐饮', '餐厅', '餐馆', '用餐', '食品', '美食', '饮食', '料理', 'dish', 'menu', 'food', 'meal', 'restaurant', 'cuisine'],
    photos: ['photo-1504674900247-0877df9cc836', 'photo-1414235077428-338989a2e8c0', 'photo-1546069901-ba9599a7e63c',
      'photo-1580476262798-bddd9f4b7369', 'photo-1610057099431-d73a1c9d2f2f', 'photo-1498837167922-ddd27525d352', 'photo-1555939594-58d7cb561ad1'] },
  // Seven, not three, and the count is the whole fix.
  //
  // Reported off a delivered 法拍房源 catalogue: 「这个是房源图片？」 — cards 1 and 2 held a
  // pool and a bedroom, cards 3 and 4 held a rainbow gradient and a slab of pink stone. Those
  // are `NEUTRAL_PHOTOS`, and they arrived by arithmetic rather than by choice:
  //
  //     tag pool                     3
  //     less the page hero           −1   (`reservePhoto`)
  //     usable for records            2
  //     records the lifecycle needs   4
  //     → `photoPoolForCount` tops the missing 2 up from the neutral textures
  //
  // Three forge gates make that the only legal plan at a pool of three, and each refuses a
  // different way out: blank fails `media field with no value`, repeating fails
  // `one image repeated` (`distinct.size < Math.min(filled.length, 7)` — no repeat is tolerated
  // until the whole of the smallest pool has been dealt, and above that forge reports instead
  // of failing, which is what keeps a 2194-row import from asking for 2194 pictures), and
  // seeding fewer records fails `validateFixturePlan`'s state coverage. `recordCountFor` will
  // not cap a lifecycle entity by photo supply either, deliberately — 「a photograph is worth
  // less than a state」. So the supply is the only thing left to move, which is what this
  // file's own `photoPoolForCount` comment already concluded: 12 of the 15 tags carried 3
  // photographs while `NEUTRAL_PHOTOS` carried 7, so the padding was reaching for a texture
  // before most tags had run out of subject.
  //
  // The four real-estate ids are not recalled and not guessed. They are `toc/toc-realestate`'s
  // own photographs — already in this repo, already shipped in a pack — re-checked twice:
  // HTTP 200, and looked at. A 200 proves an id resolves, never that it is a house; this file
  // carries the 照护承诺-illustrated-with-a-car scar for exactly that distinction. What they
  // show: an open-plan interior, a house at dusk, a house front, a house entrance.
  //
  // They are in a tag of their own, and that is the second half of the same fix. The pool
  // above was raised while its keys still began with a bare `房`, matched by substring, so
  // one pool served both subjects and the note here recorded the residual cost in its own
  // words: 「a hotel product may now draw a house where it would have drawn a room」. The
  // cost is not residual on the other side — the same substring sent every 房源 / 法拍房 /
  // 房产 entity into a *resort bedroom*, which is the delivered 海淀法拍房 site's
  // 「配图与业务完全无关」. Neither subject has to lose: split the tag, and top each half back
  // up to the seven the arithmetic above demands.
  //
  // Calibrated rather than argued. Of the 416-pack corpus's image-declaring entities,
  // exactly two carry 房 in what this function reads — 度假短租平台's `房源 RentalProperty
  // 封面图` and 房产管理's `房源 Property 图片`. Both are property, not lodging, so dropping
  // the bare key costs the corpus nothing and fixes both. A hotel keeps its own words —
  // 客房 / 房型 / 房间 are spelled out — and a hotel *product* matches 酒店 at the product
  // tier regardless.
  //
  // The three real-estate ids and four lodging ids added to reach seven were each fetched
  // (200) *and looked at*, on the rule this file already states. That is not ceremony: four
  // other candidates that answered 200 were pool villas — the resort reading again, arrived
  // at from the other side — and were rejected on sight.
  { keys: ['房源', '房产', '房屋', '楼盘', '住宅', '户型', '二手房', '法拍', '不动产', '小区',
    'real estate', 'realty', 'apartment', 'housing'],
    photos: ['photo-1600607687920-4e2a09cf159d', 'photo-1600585154340-be6161a56a0c',
      'photo-1600047509807-ba8f99d2cdde', 'photo-1600566753190-17f0baa2a6c3',
      'photo-1545324418-cc1a3fa10c00', 'photo-1502672260266-1c1ef2d93688',
      'photo-1560518883-ce09059eeffa'] },
  { keys: ['客房', '房型', '房间', '酒店', '住宿', '床位', '病床', '病房', '铺位', '宿舍', 'bed', 'ward',
    'room', 'hotel', 'suite', 'lodging', 'stay'],
    photos: ['photo-1566073771259-6a8506099945', 'photo-1611892440504-42a792e24d32',
      'photo-1582719478250-c89cae4dc85b', 'photo-1590490360182-c33d57733427',
      'photo-1631049307264-da0ec9d70304', 'photo-1618773928121-c32242e63f39',
      'photo-1445019980597-93fa8acb246c'] },
  { keys: ['宴会', '宴會', '会场', '厅', 'banquet', 'venue', 'hall', 'event', 'wedding'],
    weak: ['厅', 'hall', 'event'],
    photos: ['photo-1519671482749-fd09be7ccebf', 'photo-1464366400600-7168b8af9bc3', 'photo-1511795409834-ef04bbd61622',
      'photo-1511578314322-379afb476865', 'photo-1511285560929-80b456fea0bc', 'photo-1519741497674-611481863552', 'photo-1522673607200-164d1b6ce486'] },
  // Weak in full: every product has customers and staff. A tag that matches everything
  // decides nothing, so this one only gets to answer once the specific tags have passed.
  // The people tag is also the memorial tag, and deliberately not a second tag beside it.
  //
  // Measured across the 416 shipped packs: 88 of 203 image fields (43%) resolved to the
  // neutral texture, `digital-memorial-operations` and `cemetery-service-management-
  // operations` among the 81 packs whose every image field did. A memorial's primary
  // surface *is* a photograph of a person, so the texture there does not read as
  // "placeholder" the way it does on a 报表 — it reads as the product being unfinished,
  // which is what a delivered pt-BR memorial was reported for: four records, four
  // gradients, one of them captioned 「Domingo em família」.
  //
  // The first cut gave 逝者 its own tag pointing at these same three portraits, and the
  // corpus test refused it: one id under two subjects means a subject matched and the
  // picture still cannot say which. It was right — 逝者主照片 and 员工头像 want the same
  // picture because they *are* the same subject, and a second tag was a copy of this one
  // wearing a different name.
  //
  // Strong and weak split on subject-versus-setting, which is what this tag's own `weak`
  // list already encodes. 头像/portrait/逝者/cemetery say the picture is of a person; 员工,
  // staff and customer are role words every product has, and must keep losing to the
  // product's own subject. Portuguese and Spanish are here because a derived pack
  // declares its own `locale` and its entity labels are written in it — all 167 keys in
  // this table were Chinese or English, so a pt-BR product could match no tag on its own
  // words whatever it was about.
  // A resident of a care home is a person, and the portrait tag below is people — but its
  // seven pictures are all under forty, and a 老人档案 roster of them reads as the wrong
  // product. Every id here was fetched, rendered and looked at: colour, front-lit, four
  // women and three men, two of them East Asian faces on a product whose locale is zh-CN.
  // Nothing is shared with the tag below — the corpus test refuses one id under two
  // subjects, on the grounds that a picture then cannot say which subject it is of.
  { keys: ['老人', '长者', '長者', '居民', '住户', '院民', '养老', '養老', '敬老', '老年',
    'resident', 'elder', 'senior', 'eldercare'],
    photos: ['photo-1566616213894-2d4e1baee5d8', 'photo-1663429122432-c2769373768f',
      'photo-1616286608358-0e1b143f7d2f', 'photo-1634552516330-ab1ccc0f605e',
      'photo-1665062173657-3912ae7991e0', 'photo-1658314755819-72c38b317e61',
      'photo-1536792414922-14b978901fcd', 'photo-1472066719480-ecc7314ed065',
      'photo-1626668011687-8a114cf5a34c'] },
  { keys: ['头像', '頭像', '肖像', 'portrait', 'avatar', 'retrato',
    '逝者', '遗像', '遺像', '纪念馆', '紀念館', '追思', '悼念', '缅怀', '緬懷',
    '殡', '殯', '墓', '陵园', '陵園', '公墓', '讣告', '訃告',
    'memorial', 'obituary', 'deceased', 'funeral', 'cemetery', 'grave', 'remembrance', 'condolence',
    'falecido', 'falecida', 'fallecido', 'difunto', 'cemitério', 'cementerio',
    'jazigo', 'sepultura', 'homenagem', 'homenaje', 'luto',
    // Subject words, strong: 老人, 患者 and 护工 say the record *is* a person as plainly as
    // 头像 does, and a console about them was shipping a page of text because the only
    // portrait keys were memorial ones. 员工 and 客户 stay weak below for the reason the
    // paragraph above gives — they are role words every product has, and on a product
    // about coffee the picture must still be coffee.
    '患者', '病人', '就诊人', '护工', '护士', '护理员', '照护员', '医生', '医师',
    '学员', '会员', '访客', '来访',
    'patient', 'nurse', 'doctor', 'visitor', 'guest',
    '人', '员工', '客户', '团队', 'staff', 'customer', 'person', 'people', 'team', 'member'],
    weak: ['人', '员工', '客户', '团队', 'staff', 'customer', 'person', 'people', 'team', 'member'],
    photos: ['photo-1507003211169-0a1dd7228f2d', 'photo-1494790108377-be9c29b29330', 'photo-1519085360753-af0119f7cbe7',
      'photo-1573496359142-b8d87734a5a2', 'photo-1524504388940-b1c1722653e1', 'photo-1503342217505-b0a15ec3261c', 'photo-1529139574466-a303027c1d8b'] },
  { keys: ['商品', '产品', '零售', '店', '耗材', '物料', '备件', '库存', '资产', '物资',
    'product', 'retail', 'store', 'shop', 'goods', 'inventory', 'asset', 'consumable'],
    // 店 is a building, not an industry. 门店 on a coffee product matched here and put a
    // clothing rack on a roastery's landing page — twice, because the entity tier won
    // outright and the product tier never ran.
    weak: ['店', 'store', 'shop'],
    photos: ['photo-1441986300917-64674bd600d8', 'photo-1560472354-b33ff0c44a43', 'photo-1472851294608-062f824d29cc',
      'photo-1555041469-a586c61ea9bc', 'photo-1523275335684-37898b6baf30', 'photo-1490481651871-ab68de25d43d', 'photo-1522335789203-aabd1fc54bc9'] },
  // Ten, not three. A 車輛 console seeded seven vehicles (its 車輛分類 is a seven-state
  // lifecycle, so seven is the state coverage forge requires) against a three-photo pool,
  // and `photoPoolForCount` topped the other four up from `NEUTRAL_PHOTOS`: four of the
  // seven rows on the product's first page were textures. 「很多图片还是走的兜底」 is the
  // delivery report, and the supply is the only movable term — blank fails the media gate,
  // repeating fails `one image repeated` (seven records against a three-photo pool is below
  // the seven-photograph floor that rule now stops at, so this case is still a failure and
  // still fixed here), fewer records fails state coverage.
  { keys: ['车', '車', '运输', '物流', 'vehicle', 'car', 'fleet', 'delivery', 'logistics', 'shipping'],
    photos: ['photo-1449965408869-eaa3f722e40d', 'photo-1502877338535-766e1452684a', 'photo-1493238792000-8113da705763',
      'photo-1541443131876-44b03de101c5', 'photo-1549317661-bd32c8ce0db2', 'photo-1611760399750-bf3b95ac8f0a',
      'photo-1534571308266-5d4eaaf708db', 'photo-1604410869154-3c16714cd476', 'photo-1545289601-0b17417161ab',
      'photo-1589482570117-5fe62c6c8f11'] },
  { keys: ['建筑', '工程', '施工', '物业', 'building', 'property', 'construction', 'site', 'facility'],
    weak: ['site'],
    photos: ['photo-1486406146926-c627a92ad1ab', 'photo-1503387762-592deb58ef4e', 'photo-1487958449943-2429e8be8625',
      'photo-1541888946425-d81bb19240f5', 'photo-1587582423116-ec07293f0395', 'photo-1535732759880-bbd5c7265e3f',
      'photo-1589939705384-5185137a7f0f', 'photo-1485083269755-a7b559a4fe5e', 'photo-1504307651254-35680f356dfd'] },
  { keys: ['自然', '风景', '户外', '旅游', '景点', '目的地', '园区', '庭院',
    'nature', 'landscape', 'outdoor', 'travel', 'tour', 'scenic', 'destination'],
    photos: ['photo-1501785888041-af3ef285b470', 'photo-1470071459604-3b5ec3a7fe05', 'photo-1439853949127-fa647821eba0',
      'photo-1500534314209-a25ddb2bd429', 'photo-1500530855697-b586d89ba3ee', 'photo-1441974231531-c6227db76b6e', 'photo-1504280390367-361c6d9f38f4'] },
  { keys: ['医', '健康', '诊', '护理', '药品', '药物', '病历', '医嘱', '查房', '体征', '康复',
    'health', 'clinic', 'medical', 'care', 'patient', 'wellness', 'medicine', 'rehab'],
    weak: ['护理', 'care'],
    photos: ['photo-1576091160399-112ba8d25d1d', 'photo-1519494026892-80bbd2d6fd0d', 'photo-1505751172876-fa1923c5c528',
      'photo-1631217868264-e5b90bb7e133', 'photo-1588776814546-1ffcf47267a5', 'photo-1666214280557-f1b5022eb634', 'photo-1629909613654-28e377c37b09'] },
  { keys: ['教育', '课', '学', '培训', 'course', 'class', 'school', 'training', 'lesson', 'study'],
    // 冲煮课程 is a coffee product teaching its own subject, not a school. Same failure
    // as 门店 above, one tag over.
    weak: ['课', '学', 'class', 'lesson', 'study'],
    photos: ['photo-1524178232363-1fb2b075b655', 'photo-1503676260728-1c00da094a0b', 'photo-1497633762265-9d179a990aa6',
      'photo-1523240795612-9a054b0db644', 'photo-1434030216411-0b793f4b4173', 'photo-1541339907198-e08756dedf3f', 'photo-1523580494863-6f3031224c94'] },
  // Weak in full, for the same reason as the people tag: a 报表 or a 会议 is something
  // every product has and no product is *about*.
  { keys: ['办公', '会议', '文档', '报表', '部门', '科室', '处室', '工位', '行政',
    'office', 'meeting', 'document', 'report', 'workspace', 'desk', 'department'],
    weak: ['办公', '会议', '文档', '报表', 'office', 'meeting', 'document', 'report', 'workspace', 'desk'],
    photos: ['photo-1497366754035-f200968a6e72', 'photo-1497366216548-37526070297c', 'photo-1454165804606-c3d57bc86b40',
      'photo-1551434678-e076c223a692', 'photo-1517048676732-d65bc937f952', 'photo-1519389950473-47ba0277781c', 'photo-1556761175-4b46a572b786'] },
];

// Where an unmatched subject lands: textures and abstract surfaces that carry visual
// weight without claiming to depict the record. See the module comment — a placeholder
// that reads as a placeholder is the correct failure mode here.
//
// Seven, and the number is measured rather than chosen. This pool is the *whole* supply for
// an entity whose subject matches no tag above, and `fixtures.mjs` must seed one distinct
// photograph per record: forge's fixtures gate fails a repeated image and fails a blank one,
// and `validateFixturePlan` fails an entity that drops a record to cover fewer states. So
// the record count is the lifecycle's and the pool has to reach it.
//
// Across the 416-pack corpus, 219 entities declare an image/file/video field and their
// lifecycles run 0, 3, 4, 5 and 6 states — 22 of them at 5 or more. At four photographs
// every one of those 22 shipped a plan its own gate rejected, deterministically, and so did
// the household console that prompted this (收据与解析任务, five states, untagged `preview`).
// Seven clears the corpus's longest lifecycle with one to spare.
//
// Seven, and every one of them looked at.
//
// This list said "there is no photograph of this", and three of its seven entries were
// photographs of an office: a glass-walled corridor, an office interior, and a pair of hands
// writing beside two laptops. So the pool that exists to assert nothing was asserting
// 「this record is an office」 — on whatever entity had run out of subject, which is the same
// wrong-subject defect as the salad on the payment channel, wearing the fallback's clothes.
// One of the three was *also* in the 办公 tag, which cost that tag a photograph in silence:
// `photoPoolForCount` skips an id the pool already holds, so an office entity padding from
// here gained one fewer than the count said.
//
// All three were already in the 办公/会议 tag, so this list was not their home but their
// second copy — which is why the cost was invisible: the tag looked three photographs long
// and the textures looked seven, and the same three ids were being counted in both. Removing
// them left four real textures — two gradients, a pink stone slab, a blue-magenta wash —
// short of the seven the arithmetic above demands, and honestly so: a texture that is
// secretly a subject is worse than a shorter list.
//
// Three were added to close that. Each was fetched (HTTP 200) and looked at, per this file's
// standing rule, and each is of nothing: a black textured surface, a dark brick wall, a grey
// concrete wall. Quiet on purpose — five candidates that answered 200 were saturated
// gradients, and 「彩虹渐变」 is the exact words a delivered site was scored on. A texture
// that reads as a placeholder is this pool's job; one that shouts is a wrong answer given
// loudly. None of them appears in any tag above, which is the invariant that made the
// office photographs a silent cost.
//
// That rule was written and the four survivors it condemns were left in place, so the pool
// kept leading with the picture the rule names. `photosFor` returns this list in order and
// `fixtures.mjs` walks it from index 0, so entry one is what the first record of every
// untagged and every configuration entity shows — and entry one was the rainbow gradient.
// Three deliveries reported it in those terms: 「这个是房源图片？」 on a 法拍房源 catalogue
// padding out of this pool, 「有图还给错了」 on a 宴会 console's 企业微信通道, and 「里面的配图
// 这么恶心吗」 on that same console's 租户与门店, where 门店 is a configuration entity and its
// 顶部背景图设置 is the first card the product opens on. Each earlier fix moved the routing —
// lengthen the lodging pool, send a configuration entity here instead of to the product's
// subject — and each one routed to the same first photograph.
//
// So the four are gone: photo-1550859492 (a rainbow wash), photo-1557682224 and
// photo-1557682250 (two saturated gradients from the same set), and photo-1554755229 (the
// pink stone slab that was scored beside the rainbow). The four below replace them, fetched
// and looked at like the rest, and each is a wall: mid-grey concrete, pale grey stone,
// off-white plaster, white concrete. The pool now reads as one thing — an unphotographed
// record — which is the only claim it is entitled to make.
export const NEUTRAL_PHOTOS = [
  'photo-1541140134513-85a161dc4a00',
  'photo-1515895309288-a3815ab7cf81',
  'photo-1600456899121-68eda5705257',
  'photo-1617713965103-9fda56c89fad',
  'photo-1579492450119-80542d516179',
  'photo-1604147495798-57beb5d6af73',
  'photo-1550684376-efcbd6e3f031',
];

// 按**记录本身的名字**选图,不只按实体。
//
// 实体级的标签(上面 `PHOTO_TAGS`)回答的是「菜品这张表配什么图」:一池七张食物照按顺序发牌,
// 于是 冰镇酸梅汤 配了一盘烤串、金牌佛跳墙 配了一碗沙拉 —— 用户看一眼就说「走的兜底图」。
// 记录级的标签回答的是「这一道菜是什么」:名字里有 鱼/虾/贝/斑 的配海鲜,有 汤/羹/煲 的配汤,
// 有 茶/汁/饮/酸梅汤 的配饮品。这仍然是查表不是理解,但查的是记录自己的词,不是表的词。
//
// 键的取舍和 `headMatch` 同一条规矩:中文复合词的头在最后 —— 蟹粉狮子头 是狮子头(肉丸)而不是
// 蟹,蒜蓉粉丝蒸扇贝 是扇贝而不是粉丝,所以取**结束位置最靠后**的键,同位置取更长的键
// (冰镇酸梅汤:酸梅汤 赢过 汤)。
//
// 每个 id 都在 2026-09-11 用对照表(160×120 缩略图一屏截图)逐张看过主题,并逐个请求过 200。
export const RECORD_PHOTO_TAGS = [
  { subject: 'drink',
    keys: ['酸梅汤', '奶茶', '果汁', '汽水', '可乐', '柠檬水', '气泡水', '冰饮', '冷饮', '饮料', '饮品', '茶', '汁', '饮', '啤酒', '鸡尾酒',
      'tea', 'juice', 'soda', 'lemonade', 'smoothie', 'drink', 'beverage', 'cocktail', 'beer', 'latte'],
    photos: ['photo-1556679343-c7306c1976bc', 'photo-1497534446932-c925b458314e', 'photo-1546173159-315724a31696',
      'photo-1595981267035-7b04ca84a82d', 'photo-1558857563-b371033873b8', 'photo-1536935338788-846bb9981813',
      'photo-1544787219-7f47ccb76574'] },
  { subject: 'seafood',
    keys: ['扇贝', '东星斑', '鱼', '虾', '蟹', '贝', '鲍', '斑', '海鲜', '生蚝', '蛎', '鱿', '鳗', '三文鱼', '刺身', '寿司', '龙虾', '海参',
      'fish', 'salmon', 'shrimp', 'prawn', 'crab', 'lobster', 'scallop', 'oyster', 'seafood', 'sushi', 'sashimi', 'tuna'],
    photos: ['photo-1615141982883-c7ad0e69fd62', 'photo-1519708227418-c8fd9a32b7a2', 'photo-1565680018434-b513d5e5fd47',
      'photo-1534604973900-c43ab4c2e0ab', 'photo-1580959375944-abd7e991f971', 'photo-1599084993091-1cb5c0721cc6',
      'photo-1559847844-5315695dadae'] },
  { subject: 'poultry',
    keys: ['鸡', '鸭', '鹅', '鸽', '禽', '翅', '鸡腿', '鸡排',
      'chicken', 'duck', 'goose', 'poultry', 'wings', 'turkey'],
    photos: ['photo-1598103442097-8b74394b95c6', 'photo-1562967914-608f82629710', 'photo-1626082927389-6cd097cdc6ec',
      'photo-1604908176997-125f25cc6f3d', 'photo-1532550907401-a500c9a57435'] },
  { subject: 'meat',
    keys: ['狮子头', '牛', '羊', '猪', '肉', '排骨', '牛排', '猪扒', '肘', '蹄', '腊味', '香肠', '丸子', '肉丸',
      'beef', 'steak', 'pork', 'lamb', 'mutton', 'ribs', 'meat', 'sausage', 'brisket'],
    photos: ['photo-1544025162-d76694265947', 'photo-1600891964092-4316c288032e', 'photo-1558030006-450675393462',
      'photo-1529692236671-f1f6cf9683ba', 'photo-1432139555190-58524dae6a55', 'photo-1546964124-0cce460f38ef',
      'photo-1588168333986-5078d3ae3976'] },
  { subject: 'bbq',
    keys: ['烤', '串', '炙', '烧烤', '铁板', 'bbq', 'barbecue', 'grill', 'grilled', 'skewer', 'kebab'],
    photos: ['photo-1529193591184-b1d58069ecdd', 'photo-1555939594-58d7cb561ad1', 'photo-1544025162-d76694265947'] },
  { subject: 'noodles',
    keys: ['面', '粉', '米线', '拉面', '刀削', '河粉', '意面', '乌冬', '馄饨', '云吞',
      'noodle', 'noodles', 'ramen', 'pho', 'udon', 'pasta', 'spaghetti', 'wonton'],
    photos: ['photo-1569718212165-3a8278d5f624', 'photo-1557872943-16a5ac26437e', 'photo-1591814468924-caf88d1232e1',
      'photo-1582878826629-29b7ad1cdc43', 'photo-1585032226651-759b368d7246', 'photo-1552611052-33e04de081de'] },
  { subject: 'soup',
    keys: ['佛跳墙', '汤', '羹', '粥', '煲', '炖', '火锅', '砂锅',
      'soup', 'stew', 'broth', 'congee', 'porridge', 'hotpot', 'hot pot', 'chowder'],
    photos: ['photo-1547592166-23ac45744acd', 'photo-1603105037880-880cd4edfb0d', 'photo-1582878826629-29b7ad1cdc43',
      'photo-1591814468924-caf88d1232e1'] },
  { subject: 'staple',
    keys: ['饭', '米', '糯米', '炒饭', '饺', '饺子', '包子', '馒头', '烧麦', '点心', '饼', '粽', '汤圆', '春卷',
      'rice', 'dumpling', 'dumplings', 'bao', 'bun', 'dim sum', 'pancake', 'roll'],
    photos: ['photo-1512058564366-18510be2db19', 'photo-1496116218417-1a781b1c416c', 'photo-1541696432-82c6da8ce7bf',
      'photo-1626804475297-41608ea09aeb', 'photo-1563245372-f21724e3856d', 'photo-1585032226651-759b368d7246'] },
  { subject: 'cold',
    keys: ['凉拌', '凉菜', '沙拉', '拌', '卤', '冷盘', '前菜', '开胃',
      'salad', 'cold dish', 'appetizer', 'starter', 'slaw'],
    photos: ['photo-1540189549336-e6e99c3679fe', 'photo-1512621776951-a57141f2eefd', 'photo-1546793665-c74683f339c1',
      'photo-1505253716362-afaea1d3d1af', 'photo-1490645935967-10de6ba17061', 'photo-1543362906-acfc16c67564'] },
];

/**
 * 这条记录自己的名字说它是什么。命中返回那个主题的图池,没命中返回 null —— 调用方回到实体级。
 * 取结束位置最靠后的键,同位置取最长的(见上)。
 */
export function recordPhotosFor(recordText) {
  const haystack = String(recordText ?? '').toLowerCase();
  if (!haystack) return null;
  let best = null;
  for (const tag of RECORD_PHOTO_TAGS) {
    for (const key of tag.keys) {
      if (!matchesKey(haystack, key)) continue;
      const end = haystack.lastIndexOf(key) + key.length;
      if (!best || end > best.end || (end === best.end && key.length > best.key.length)) best = { tag, key, end };
    }
  }
  return best ? { subject: best.tag.subject, photos: best.tag.photos, matched: best.key } : null;
}

export function allPhotoIds() {
  return [...new Set([...PHOTO_TAGS.flatMap(tag => tag.photos), ...RECORD_PHOTO_TAGS.flatMap(tag => tag.photos), ...NEUTRAL_PHOTOS])];
}

// The bucket a subject falls into. `haystack` is whatever the caller can say about what
// the picture is *of* — an entity label, its name, the image field's label — joined into
// one string. Longest key first so `宴会厅` is not decided by `厅` alone... actually the
// keys are matched by substring in declaration order, and the tables above are ordered
// most-specific-domain first for exactly that reason.
// ASCII keys match on a word boundary; CJK keys match as substrings, because Chinese
// has no word boundaries to anchor to.
//
// Plain `includes` for both was the first version and it is wrong in a way that looks
// right: `CarePledge` contains `car`, so 照护承诺 was illustrated with a photograph of a
// **car** — matched, deterministic, and nonsense. The entity `name` is an English
// identifier and English identifiers are full of other words' substrings; that is
// exactly where this kind of match goes wrong and never announces it.
// A single CJK character is a word in some compounds and a syllable in others, and
// `includes` cannot tell them apart — the same failure the ASCII branch below already guards
// with a word boundary, in the one script that has none.
//
// Measured over the 416-pack corpus rather than imagined: every single-character CJK key was
// run against every entity that declares an image field, and the two-character window it
// landed in was printed. Most hits are real (车型, 车队, 菜品, 菜谱, 课程, 门诊, 墓园). Four
// are not, and each is a photograph of the wrong thing:
//
//   无人机 -> 人    a drone flight path illustrated with a portrait
//   化学品 -> 学    a hazardous-materials record illustrated with a classroom
//   告别厅 -> 厅    a funeral hall illustrated with a banquet
//   酒店   -> 店    lodging illustrated with a retail storefront
//
// Blinded rather than blocked: the compound is removed from the haystack and the key is
// re-tested, so 「无人机与人员调度」 still matches 人 on the half that means a person. A flat
// refusal would have thrown that away too.
const COMPOUND_BLIND_SPOTS = {
  人: ['无人机', '无人'],
  学: ['化学'],
  厅: ['告别厅'],
  店: ['酒店'],
};

function matchesKey(haystack, key) {
  if (!/^[\x20-\x7e]+$/u.test(key)) {
    const blind = COMPOUND_BLIND_SPOTS[key];
    if (!blind) return haystack.includes(key);
    return blind.reduce((text, word) => text.split(word).join(''), haystack).includes(key);
  }
  return new RegExp(`(?:^|[^a-z0-9])${key.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}(?:[^a-z0-9]|$)`, 'u')
    .test(haystack);
}

// `strength: 'strong'` ignores every key a tag marked weak; `'weak'` considers all of
// them. Declaration order still decides between two tags that both match.
function matchOne(text, strength) {
  const haystack = String(text ?? '').toLowerCase();
  if (!haystack) return null;
  for (const tag of PHOTO_TAGS) {
    const weak = new Set(tag.weak ?? []);
    const keys = strength === 'strong' ? tag.keys.filter(key => !weak.has(key)) : tag.keys;
    const hit = keys.find(key => matchesKey(haystack, key));
    if (hit) return { tag, key: hit };
  }
  return null;
}

// Four tiers, then neutral. The entity is asked first — a 菜品 on a hotel product should
// get food, not the hotel's own subject — and the *product* second, which is what makes
// an abstract entity land somewhere sensible instead of on a texture: 照护承诺 and
// 服务区域 match nothing on their own, but the product they belong to is a pet-boarding
// site, and a photograph of a dog is a better answer there than a gradient.
//
// Then the whole ladder runs a second time with the weak keys admitted. The two-tier
// version put a 门店 entity on a coffee product into a clothing store and a 冲煮课程 into
// a lecture hall, and the product tier — which knows the word 咖啡 — never got to run,
// because a weak entity match is still a match. A generic key must lose to the product's
// own subject and beat nothing but the texture: strong entity, strong product, weak
// entity, weak product, neutral.
//
// A weak *product* match is still worth having. `店` is a poor reason to show a shop
// front, but on a product whose only other word is 管理系统 it is a better one than a
// gradient.
// A record nobody looks at, and the one answer this ladder could not give.
//
// The ladder below always answers. That is right for 照护承诺 and 服务区域 — abstract, but
// still *of* the product's subject — and it is wrong for a system-configuration row, which
// is not of anything. Measured on a delivered 宴会 console: 「微信支付通道」 matched nothing
// on its own, fell through to the product tier, and the product is called 「宴策通酒店餐饮与
// 宴会一体化运营系统」 — so a payment channel was illustrated with **a photograph of a salad
// bowl**. Its sibling 「企业微信通道」 matched nothing anywhere and got the neutral texture: a
// rainbow gradient. Reported as 「有图还给错了」, and both halves are the same defect — a
// tier that answers when the honest answer is nothing.
//
// The rule already existed one layer up and only there: `prd-payload.mjs` downgrades an
// `image` field to `text` when the PRD marks that entity `settings-aggregate`. That keys on
// a word the document has to say, so a `derive`-authored domain — every domain no pack
// covers — never gets it.
//
// Calibrated over the 416-pack corpus, against the 202 entities that declare an image
// field, because the obvious word list is wrong in the expensive direction: 模板 / 策略 /
// `channel` / `rule` / `policy` took the picture away from 视频模板·预览图 and
// 渠道预览·预览图, which are previews somebody is meant to look at. The list below is the
// center-words that are only ever system configuration, and it takes the photograph from
// **0 of those 202** while catching 支付通道 / 企业微信通道 / 参数设置 / 结算科目.
//
// `渠道` is deliberately absent and `通道` deliberately present: a 渠道 is a route to market
// and often has a logo, a 通道 in this family is a wired integration.
const CONFIGURATION = new RegExp([
  '通道', '参数设置', '参数', '设置', '配置', '结算科目', '科目', '字典', '开关',
  '税率', '账套', '编码规则',
].join('|'), 'iu');

/** True for an entity whose records are configuration rather than things anybody looks at. */
export function isConfigurationSubject(entityText) {
  return CONFIGURATION.test(String(entityText ?? ''));
}

// Which of several matching tags is the entity actually *about*.
//
// `matchOne` answers in `PHOTO_TAGS` declaration order, which is a tie-break rather than
// a judgement, so a label naming two subjects gets whichever tag happens to be written
// higher up this file. Measured: a pet-boarding product's 寄养房型 matched 寄养 in the
// 宠物 tag and never reached 房型 in the 客房 tag below it, so every room in a room
// catalogue was illustrated with an animal — a hamster on a road under 观景大床房.
//
// A Chinese compound puts its head last: 寄养房型 is a 房型 qualified by 寄养, and the
// modifier is the setting while the head is the subject. So among the keys that match,
// the one ending latest names what the record *is*. English compounds head the same way
// (`boarding room`, `pet portrait`), and a single-key label is unaffected either way.
//
// **Only inside the entity's own label.** `photosFor`'s haystack is four segments joined
// — label, entity name, field label, field name — and its last segment is the field's
// ascii column name. Run over the whole string this rule prefers `portrait` over 长者,
// `property` over 房源 and `avatar` over 宠物: measured, it changed 4 of the corpus's 203
// image-declaring entities and all four were the label losing to its own column name.
// Confined to the label it changes **0 of 203** — every shipped pack resolves exactly as
// before — and still answers the derived case, which is the whole of what it is for.
//
// The tier stays `entity` on purpose. This is not a new place to look, it is a better
// choice of key in the place the ladder already looked first, and `prd-draft.mjs`,
// `render-app.mjs` and four tests read that tier by name.
function headMatch(subjectText) {
  const haystack = String(subjectText ?? '').toLowerCase();
  if (!haystack) return null;
  let best = null;
  for (const tag of PHOTO_TAGS) {
    const weak = new Set(tag.weak ?? []);
    for (const key of tag.keys) {
      if (weak.has(key) || !matchesKey(haystack, key)) continue;
      // `lastIndexOf`, so a key appearing twice scores at its latest appearance — the
      // same reading that makes the head the subject.
      const end = haystack.lastIndexOf(key) + key.length;
      if (!best || end > best.end || (end === best.end && key.length > best.key.length)) {
        best = { tag, key, end };
      }
    }
  }
  return best;
}

export function photosFor(entityText, productText, subjectText = '') {
  // Asked of the entity only. The product tier is exactly what went wrong here, so a
  // configuration row must not be allowed to reach it.
  //
  // The neutral texture, and deliberately not *nothing*. Withholding the value outright was
  // tried first and forge's own fixtures gate refuses it — 「`logo`: 2 of 2 records are
  // blank, and this field is rendered as an image … A blank renders as a grey box with the
  // alt text sitting in it」 — which is correct: a declared image field draws a slot whether
  // or not this generator fills it, so an empty one is a grey box rather than an absence.
  // What this branch can honestly fix is *which* picture, and the ranking is not close: a
  // texture says "no photograph of this"; a salad bowl says "this payment channel is food".
  //
  // The picture disappearing entirely is a real answer, and it is the author's to give one
  // layer up: a configuration entity should not declare an `image` field at all, which is
  // exactly what `prd-payload.mjs` already does for a `settings-aggregate` (`image` -> `text`).
  if (isConfigurationSubject(entityText)) {
    return { photos: NEUTRAL_PHOTOS, matched: null, tier: 'configuration' };
  }
  const ladder = [
    ['entity', entityText, 'strong'],
    ['product', productText, 'strong'],
    ['entity-weak', entityText, 'weak'],
    ['product-weak', productText, 'weak'],
  ];
  for (const [tier, text, strength] of ladder) {
    // The head of the entity's own label outranks declaration order, and nothing else
    // does. A caller that passes no subject gets the previous behaviour exactly.
    const hit = (tier === 'entity' ? headMatch(subjectText) : null) ?? matchOne(text, strength);
    if (hit) return { photos: hit.tag.photos, matched: hit.key, tier };
  }
  return { photos: NEUTRAL_PHOTOS, matched: null, tier: 'neutral' };
}

// Re-checks every id with a real request. Called by `nocode precompute`, never at
// scaffold time — the runtime must not depend on the network being up, and a photograph
// that 404s at render is exactly the failure this whole file exists to close.
export async function verifyPhotos({ timeoutMs = 15000 } = {}) {
  const ids = allPhotoIds();
  const results = await Promise.all(ids.map(async id => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(
        `https://images.unsplash.com/${id}?auto=format&fit=crop&w=80&q=40`,
        { method: 'GET', signal: controller.signal },
      );
      return { id, status: response.status };
    } catch (error) {
      return { id, status: 0, error: String(error?.name ?? error) };
    } finally {
      clearTimeout(timer);
    }
  }));
  return {
    checked: results.length,
    ok: results.filter(r => r.status === 200).length,
    failed: results.filter(r => r.status !== 200),
  };
}
