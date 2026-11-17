"""只對隔離候選 port 執行；不在正式房間留下測試資料。"""
import urllib.request,json,re,sys
base=sys.argv[1]
assert ':15199' in base
html=urllib.request.urlopen(base).read().decode();assert '小小棋營' in html
for path in set(re.findall(r'(?:src|href)="(/assets/[^\"]+)"',html)):
 assert urllib.request.urlopen(base+path).status==200
def post(path):
 r=urllib.request.urlopen(urllib.request.Request(base+path,data=b'{}',headers={'Content-Type':'application/json'}));assert r.status==201;return json.load(r)
created=post('/api/rooms');joined=post('/api/rooms/'+created['room']['code']+'/join');assert len(joined['room']['players'])==2
assert joined['room']['status']=='rolling'
print('首頁、靜態資產、建立房間、加入房間：通過')
