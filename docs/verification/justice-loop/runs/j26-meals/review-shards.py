import json, sys
d=sys.argv[1].rstrip('/')+'/'
r=json.load(open(d+'Restaurant.json',encoding='utf-8'))
rest=[
 dict(name='명동 손칼국수', category='한식', menu='바지락 칼국수', address='서울 중구 명동길 32', recommended=True, favorite=True, note='점심시간엔 줄이 길어요.'),
 dict(name='홍콩반점 0410', category='중식', menu='짬뽕, 탕수육', address='서울 마포구 양화로 45', recommended=True, favorite=False, note='매운 짬뽕이 시그니처.'),
 dict(name='스시 오마카세 긴자', category='일식', menu='런치 오마카세', address='서울 강남구 테헤란로 152', recommended=True, favorite=True, note='예약 필수.'),
 dict(name='브루클린 더 버거 조인트', category='양식', menu='치즈버거 세트', address='서울 용산구 이태원로 27', recommended=False, favorite=True, note='감자튀김 리필 가능.'),
 dict(name='신당동 떡볶이 타운', category='분식', menu='즉석 떡볶이', address='서울 중구 다산로 33', recommended=True, favorite=False, note='둘이서 2인분이면 충분.'),
 dict(name='카페 온화', category='카페', menu='플랫화이트, 바스크 치즈케이크', address='서울 성동구 연무장길 12', recommended=True, favorite=True, note='창가 자리 추천.'),
]
for rec,new in zip(r['records'],rest): rec.update(new)
json.dump(r,open(d+'Restaurant.json','w',encoding='utf-8'),ensure_ascii=False,indent=1)
m=json.load(open(d+'MealRecord.json',encoding='utf-8'))
meals=[
 dict(restaurantName='명동 손칼국수', restaurant='명동 손칼국수', category='한식', eatenAt='2026-09-06', mealTime='점심', memo='이거 먹었어요! 🍽️ 국물이 진했다.'),
 dict(restaurantName='카페 온화', restaurant='카페 온화', category='카페', eatenAt='2026-09-05', mealTime='간식', memo='치즈케이크 반 조각.'),
 dict(restaurantName='홍콩반점 0410', restaurant='홍콩반점 0410', category='중식', eatenAt='2026-09-03', mealTime='저녁', memo='짬뽕 곱빼기.'),
 dict(restaurantName='스시 오마카세 긴자', restaurant='스시 오마카세 긴자', category='일식', eatenAt='2026-09-01', mealTime='점심', memo='런치 코스 12피스.'),
 dict(restaurantName='브루클린 더 버거 조인트', restaurant='브루클린 더 버거 조인트', category='양식', eatenAt='2026-08-29', mealTime='저녁', memo='더블 치즈버거.'),
 dict(restaurantName='신당동 떡볶이 타운', restaurant='신당동 떡볶이 타운', category='분식', eatenAt='2026-08-24', mealTime='간식', memo='튀김 추가.'),
]
for rec,new in zip(m['records'],meals): rec.update(new)
json.dump(m,open(d+'MealRecord.json','w',encoding='utf-8'),ensure_ascii=False,indent=1)
print('shards edited', len(r['records']), len(m['records']))
