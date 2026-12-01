import re,sys
css=open(sys.argv[1]).read()
start=css.find('/* ===== DARK (generated) =====')
if start>=0:
    end=css.find('/* ===== /DARK ===== */', start)
    css=css[:start]+(css[end+len('/* ===== /DARK ===== */'):] if end>=0 else '')
src=css
def lum(h):
    h=h.lstrip('#')
    if len(h)==3: h=''.join(c*2 for c in h)
    if len(h)!=6: return None
    r,g,b=(int(h[i:i+2],16)/255 for i in (0,2,4)); return 0.2126*r+0.7152*g+0.0722*b
def sat(h):
    h=h.lstrip('#'); h=''.join(c*2 for c in h) if len(h)==3 else h
    r,g,b=(int(h[i:i+2],16) for i in (0,2,4)); return max(r,g,b)-min(r,g,b)
HEX=r'#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b'
SKIP=re.compile(r'cover|\.top\b|tabbar|cmdk|kicker|\.white|print|@|ph-hero|bn-team|sg-head|im-dh|logo|::view|r-three|st-c\.|mvp-rank')
out=[]
# strip comments, walk rules incl. inside @media (keep media wrapper)
src=re.sub(r'/\*.*?\*/','',src,flags=re.S)
def walk(text, media=None):
    i=0
    while True:
        m=re.search(r'([^{}]+)\{', text[i:])
        if not m: break
        sel=m.group(1).strip(); j=i+m.end()
        if sel.startswith('@media') or sel.startswith('@supports'):
            depth=1; k=j
            while depth and k<len(text):
                if text[k]=='{': depth+=1
                elif text[k]=='}': depth-=1
                k+=1
            if 'print' not in sel: walk(text[j:k-1], sel)
            i=k; continue
        if sel.startswith('@'):
            depth=1; k=j
            while depth and k<len(text):
                if text[k]=='{': depth+=1
                elif text[k]=='}': depth-=1
                k+=1
            i=k; continue
        k=text.find('}', j); body=text[j:k]; i=k+1
        if SKIP.search(sel): continue
        decl=[]
        for d in body.split(';'):
            if ':' not in d: continue
            p,v=d.split(':',1); p=p.strip().lower(); v=v.strip(); imp=' !important' if '!important' in v else ''
            if p in ('background','background-color'):
                if re.search(r'gradient|url\(',v): 
                    if re.search(r'#fff\b|#ffffff|white',v): decl.append(f'background:#17181c{imp}')
                    continue
                hs=re.findall(HEX,v); w='white' in v
                if w or (hs and lum(hs[0]) is not None and lum(hs[0])>0.82):
                    L=1.0 if w else lum(hs[0]); s=0 if w else sat(hs[0])
                    if s>40: col='#2a1a1e' if hs[0].lower().startswith('#f') and int(hs[0][1:3] if len(hs[0])==7 else hs[0][1]*2,16)>230 and s>40 else '#232428'
                    else: col='#17181c' if L>0.97 else '#202126' if L>0.9 else '#26272c'
                    decl.append(f'background:{col}{imp}')
            elif p=='color':
                hs=re.findall(HEX,v)
                if 'var(--ink)' in v or (hs and lum(hs[0]) is not None and lum(hs[0])<0.25 and sat(hs[0])<40): decl.append(f'color:#e8e9ec{imp}')
                elif hs and lum(hs[0]) is not None and 0.25<=lum(hs[0])<0.55 and sat(hs[0])<40: decl.append(f'color:#a4a9b3{imp}')
            elif p.startswith('border') and 'radius' not in p and 'collapse' not in p and 'spacing' not in p:
                hs=re.findall(HEX,v)
                if hs and lum(hs[0]) is not None and lum(hs[0])>0.8 and sat(hs[0])<40:
                    decl.append(f'{p}:{re.sub(HEX,"#2c2e34",v.replace("!important","").strip())}{imp}')
            elif p=='box-shadow' and 'inset' not in v and re.search(r'#fff\b',v)==None: pass
        if decl:
            sels=','.join(('html.dark '+x.strip()) if not x.strip().startswith(('html','body',':root')) else x.strip().replace('html','html.dark',1).replace(':root','html.dark',1).replace('body','html.dark body',1) for x in sel.split(','))
            rule=f'{sels}{{{";".join(decl)}}}'
            out.append(f'{media}{{{rule}}}' if media else rule)
walk(src)
base='''html.dark{color-scheme:dark;--bg:#0e0f12;--card:#17181c;--ink:#e9eaee;--ink-2:#c9ccd3;--muted:#9aa0aa;--line:#2a2c32;--soft:#202126;--red-soft:#3a1218;--red-line:#5a1c25;--shadow:0 1px 2px rgba(0,0,0,.4),0 10px 30px rgba(0,0,0,.35)}
html.dark body{background:#0e0f12;color:#e9eaee}
html.dark input,html.dark select,html.dark textarea{background:#202126;color:#e9eaee;border-color:#34363d}
html.dark th{background:#1c1d21}html.dark tbody tr:hover>td{background:#1c1d22}html.dark td{border-bottom-color:#25272c}
html.dark .tile .big{background:linear-gradient(180deg,#fff 55%,#c9ccd3);-webkit-background-clip:text;background-clip:text;color:transparent}
html.dark .card,html.dark .tile{border-color:rgba(255,255,255,.05)}
html.dark .muted{color:#9aa0aa}html.dark a:hover{color:#ff5a70}
html.dark [id$="-app"]>p.muted:only-child{background:linear-gradient(100deg,#1b1c20 30%,#25262b 50%,#1b1c20 70%);background-size:200% 100%}
html.dark .foot{background:#08090b}
'''
open(sys.argv[1],'w').write(css.rstrip()+'\n\n/* ===== DARK (generated) ===== */\n'+base+'\n'.join(out)+'\n/* ===== /DARK ===== */\n')
print(len(out),'dark rules')
