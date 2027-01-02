# Seamless mist: random noise filtered by frequency repeats at its edges by nature.
import numpy as np; from PIL import Image
W,H=1024,384; r=np.random.default_rng(7)
fy=np.fft.fftfreq(H)[:,None]*H; fx=np.fft.rfftfreq(W)[None,:]*W
f=np.sqrt((fx*1.0)**2+(fy*1.5)**2); f[0,0]=1
def layer(p,lo): 
    a=np.fft.irfft2(np.fft.rfft2(r.normal(size=(H,W)))*f**-p*(f>=lo)*np.exp(-(f/70)**2),s=(H,W)); return (a-a.mean())/a.std()
n=layer(1.9,2); warp=layer(2.2,2)
y,x=np.mgrid[0:H,0:W]; n=n[(y+(warp*14)).astype(int)%H,(x+(np.roll(warp,200,1)*26)).astype(int)%W]
a=np.clip((n+0.35)/2.6,0,1)**1.25
im=Image.fromarray((a*255).astype('uint8')); from PIL import ImageFilter
t=Image.new('L',(W*3,H*3)); [t.paste(im,(i*W,j*H)) for i in range(3) for j in range(3)]
im=t.filter(ImageFilter.GaussianBlur(1.6)).crop((W,H,2*W,2*H))
o=Image.new('RGBA',(W,H),(255,255,255,0)); o.putalpha(im); o.save('frontend/src/assets/haze.webp',quality=60,alpha_quality=70,method=6)

import os; print(os.path.getsize('frontend/src/assets/haze.webp'), a.mean())
