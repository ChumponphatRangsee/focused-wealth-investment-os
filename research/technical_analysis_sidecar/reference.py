"""Independent offline reference with pandas EWM and explicit SMA seeds."""
import math,json,pandas as pd
v=[100+0.07*i+4*math.sin(i*.37)+2*math.cos(i*.11) for i in range(750)]
def ewm(s,n,alpha):
    s=pd.Series(s).reset_index(drop=True)
    seed=s.iloc[:n].mean()
    return pd.concat([pd.Series([seed]),s.iloc[n:]],ignore_index=True).ewm(alpha=alpha,adjust=False).mean()
def ema(s,n):return ewm(s,n,2/(n+1))
d=pd.Series(v).diff().dropna();gain=ewm(d.clip(lower=0),14,1/14).iloc[-1];loss=ewm(-d.clip(upper=0),14,1/14).iloc[-1]
m=ema(v,12).iloc[14:].reset_index(drop=True)-ema(v,26);sig=ema(m,9).iloc[-1]
r={'close':v[-1],**{f'ema{n}':ema(v,n).iloc[-1] for n in [20,50,200]},'rsi14':100-100/(1+gain/loss),'macd':m.iloc[-1],'macd_signal':sig,'macd_histogram':m.iloc[-1]-sig}
# Independent OHLC fixture includes gaps and varying high/low ranges.
bars=[]
for i,c in enumerate(v):
    o=c+2.5*math.sin(i*.73)
    h=max(o,c)+.2+(i%11)*.13
    l=min(o,c)-.3-(i%7)*.17
    bars.append(dict(t=i*14400000,o=o,h=h,l=l,c=c,v=100+i,closed=True))
frame=pd.DataFrame(bars)
prev=frame.c.shift(1)
tr=pd.concat([frame.h-frame.l,(frame.h-prev).abs(),(frame.l-prev).abs()],axis=1).max(axis=1)
atr14=ewm(tr,14,1/14).iloc[-1]
with open('reference.json','w') as f:json.dump({'prices':v,'expected':r,'bars':bars,'expected_atr14':atr14},f)
