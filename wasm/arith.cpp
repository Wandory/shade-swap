// Prints a digest of many results. Compile once with the original webcli sources
// on Linux and once with em++ and the patched ones: the digests must be equal.
#include "pvac/include/pvac/pvac.hpp"
#include <cstdio>
using namespace pvac;
static uint64_t s0=0x9E3779B97F4A7C15ULL;
static uint64_t rnd(){s0^=s0<<13;s0^=s0>>7;s0^=s0<<17;return s0*0x2545F4914F6CDD1DULL;}
static uint64_t edge(int i){static const uint64_t e[]={0,1,2,18,19,20,0xFFFFFFFFULL,0x100000000ULL,FE_MASK51,FE_MASK51-1,FE_MASK51-18,UINT64_MAX,UINT64_MAX-1,1ULL<<63,MASK63};return e[i%15];}
static uint64_t pick(){return rnd()%4==0?edge(rnd()%15):rnd();}
int main(){Sha256 h;h.init();auto put=[&](uint64_t x){sha256_acc_u64(h,x);};
 auto fe=[&](const Fe25519& f){uint8_t b[32];fe_tobytes(b,f);h.update(b,32);};
 for(int i=0;i<400000;i++){
  Fe25519 a,b;for(int k=0;k<5;k++){a.v[k]=pick()&FE_MASK51;b.v[k]=pick()&FE_MASK51;}
  // limbs as they are after additions: slightly above 51 bits
  if(i%3==0){a=fe_add(a,b);b=fe_sub(b,a);} if(i%7==0){for(int k=0;k<5;k++)a.v[k]+=rnd()&0xFFFF;}
  auto m=fe_mul(a,b),q=fe_sq(a);fe(m);fe(q);fe(fe_mul(m,q));fe(fe_sub(fe_sq(m),fe_mul(m,m)));
  uint64_t f[4];for(auto& v:f)v=pick();Fp x=fp_from_words(f[0],f[1]),y=fp_from_words(f[2],f[3]);auto z=fp_mul(x,y);put(z.lo);put(z.hi);
  Scalar s,t;for(int k=0;k<4;k++){s.v[k]=pick();t.v[k]=pick();}
  uint64_t wide[8];for(int k=0;k<4;k++)wide[k]=s.v[k];for(int k=4;k<8;k++)wide[k]=pick();s=sc_reduce512(wide,ScalarRule::Wide);
  auto w=sc_mul(s,t,ScalarRule::Wide),v=sc_mul(s,t);for(int k=0;k<4;k++){put(w.v[k]);put(v.v[k]);}
  if(i%4000==0){uint8_t r[32];auto p=ext_scalarmul(ed_basepoint(),w);auto c=rist_encode(p);h.update(c.data(),32);ExtPoint d;put(rist_decode(d,c));fe(fe_inv(a));}
 }
 uint8_t o[32];h.finish(o);for(int i=0;i<32;i++)printf("%02x",o[i]);printf("\n");}
