import json,urllib.request as u,os,sys,concurrent.futures as c
os.chdir(sys.argv[1]); P=[p for p in json.load(open('p.json')) if p['slug']!='moryesilmod']
def g(p):
    s=p['slug']; v=json.load(u.urlopen(f'https://api.modrinth.com/v2/project/{s}/version')); os.makedirs('jars/'+s,exist_ok=True)
    json.dump(v,open(f'jars/{s}/versions.json','w'))
    k=[x for x in v if '1.21.11' in x['game_versions']] or v; x=k[0]; f=([a for a in x['files'] if a['primary']] or x['files'])[0]
    u.urlretrieve(f['url'],f'jars/{s}/mod.jar')
    return p['downloads'],s,x['version_number'],x['game_versions'][-2:],x['loaders'],f['size']//1024,'KB deps',[(d['project_id'],d['dependency_type']) for d in x['dependencies']]
for r in sorted(c.ThreadPoolExecutor(6).map(g,P),reverse=True): print(*r)
