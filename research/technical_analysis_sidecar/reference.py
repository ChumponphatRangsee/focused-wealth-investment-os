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
with open('reference.json','w') as f:json.dump({'prices':v,'expected':r},f)
