import sys, json, numpy as np, pandas as pd
from scipy import stats
df=pd.read_parquet(sys.argv[1]); out=sys.argv[2]
rng=np.random.default_rng(11)
c=df[df.adjusted_paired_delta_s.notna()&df.canon].copy(); c['x']=c.adjusted_paired_delta_s
T={'FOLLOW','BATTLE'}
ot=np.where(c.own_state.isin(T),'T',np.where(c.own_state=='CLEAR','C','U'))
mt=np.where(c.mate_state.isin(T),'T',np.where(c.mate_state=='CLEAR','C','U'))
c['disc']=((ot=='T')&(mt=='C'))|((ot=='C')&(mt=='T'))
c['own_only']=(ot=='T')&(mt=='C'); c['mate_only']=(ot=='C')&(mt=='T')
c['unk']=(ot=='U')|(mt=='U')
def j(n,a=0.025):
    if n<6: return None
    cdf=stats.binom.cdf(np.arange(n),n,.5); k=np.where(cdf<=a+1e-12)[0]; return int(k.max()+1) if len(k) else None
rows=[]
for cr,g in c.groupby('car_race'):
    x=np.sort(g.x.values); n=len(x)
    if n<6: continue
    jj=j(n); lo,hi=x[jj-1],x[n-jj]
    s0=np.median(x); keep=g.x.values[~g.disc.values]; k=len(keep)
    s5=np.median(keep) if k>=6 else np.nan
    rnd=np.median([np.median(rng.choice(g.x.values,k,replace=False)) for _ in range(40)]) if k>=6 else np.nan
    rnd_abs=np.median([abs(np.median(rng.choice(g.x.values,k,replace=False))-s0) for _ in range(40)]) if k>=6 else np.nan
    rows.append(dict(car_race=cr,n=n,n_disc=int(g.disc.sum()),n_own_only=int(g.own_only.sum()),n_mate_only=int(g.mate_only.sum()),n_unk=int(g.unk.sum()),
        S0=s0,lo=lo,hi=hi,S5=s5,abs5=abs(s5-s0),rnd_abs=rnd_abs,
        sign_flip=(np.sign(s5)!=np.sign(s0)) and min(abs(s5),abs(s0))>=0.0,
        s5_outside_ci=(s5<lo or s5>hi) if np.isfinite(s5) else np.nan))
p=pd.DataFrame(rows)
p['net']=(p.n_own_only-p.n_mate_only)/p.n
p['unk_share']=p.n_unk/p.n
p['excl0']=(p.lo>0)|(p.hi<0)
# would the sign survive dropping discordant laps, among races whose CI excludes zero?
ex=p[p.excl0&(p.n>=12)]
R={'n_car_races':len(p),'disc_share_median':round(float((p.n_disc/p.n).median()),3),'disc_share_p90':round(float((p.n_disc/p.n).quantile(.9)),3),
 'S5_available':round(float(p.S5.notna().mean()),3),'S5_median_abs_change':round(float(p.abs5.median()),3),'random_same_size_median_abs_change':round(float(p.rnd_abs.median()),3),
 'S5_sign_flip_all':int(p.sign_flip.sum()),'S5_outside_S0_ci':int(p.s5_outside_ci.fillna(False).sum()),
 'among_ci_excludes_zero_n':len(ex),'among_ci_excl0_S5_sign_flip':int(ex.sign_flip.sum()),'among_ci_excl0_S5_inside_ci':round(float((~ex.s5_outside_ci.astype(bool)).mean()),3),
 'unk_share_median':round(float(p.unk_share.median()),3),'share_unk_gt_0.5':round(float((p.unk_share>0.5).mean()),3),
 'abs_net_ge_0.15':round(float((p.net.abs()>=0.15).mean()),3)}
# evidence classes
n=p.n; half=np.maximum(p.hi.abs(),p.lo.abs())
cls=np.select([n<12,p.excl0,half<=0.10,half<=0.20],['thin','gap','close_0.10','close_0.20'],'uncertain')
R['class_counts_n_ge_6']=pd.Series(cls).value_counts().to_dict()
R['ci_halfspan_quantiles']=half[n>=12].quantile([.1,.25,.5]).round(3).to_dict()
# which races have S5 flip with material gap
fl=p[p.sign_flip & (p.S0.abs()>=0.05) & (p.S5.abs()>=0.05)].sort_values('net')
R['material_flip_examples']=fl[['car_race','n','n_own_only','n_mate_only','n_unk','S0','lo','hi','S5']].round(3).head(12).to_dict('records')
R['material_flip_count']=len(fl)
R['material_flip_with_ci_excl0']=int((fl.lo.gt(0)|fl.hi.lt(0)).sum())
p.to_csv(out+'/discordant_drop_sensitivity.csv',index=False)
print(json.dumps(R,indent=1,default=str))
