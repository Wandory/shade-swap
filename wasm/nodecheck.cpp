// The judge: verification code taken from the Octra node, strict mainnet mode.
#include "pvac/pvac.hpp"
#include "pvac_serialize.hpp"
#include <cstdio>
#include <fstream>
#include <string>
using namespace std;
static vector<uint8_t> d64(const string& s){vector<uint8_t> o;uint32_t v=0;int n=0;for(char c:s){int x=c>='A'&&c<='Z'?c-65:c>='a'&&c<='z'?c-71:c>='0'&&c<='9'?c+4:c=='+'?62:c=='/'?63:-1;if(x<0)continue;v=v<<6|x;n+=6;if(n>=8){n-=8;o.push_back(v>>n);}}return o;}
int main(int c,char** a){ifstream f(a[1]);string A,B,w,kind,ct,mi,pr,pt;getline(f,A);getline(f,B);int bad=0,n=0;
 auto key=[](const string& t){auto r=d64(t);return pvac_ser::deserialize_pubkey(r.data(),r.size());};
 auto cip=[](const string& t){auto r=d64(t);return pvac_ser::deserialize_cipher(r.data(),r.size());};
 auto pa=key(A),pb=key(B);const auto rule=pvac::ScalarRule::Wide;
 while(getline(f,w)&&getline(f,kind)&&getline(f,ct)&&getline(f,mi)&&getline(f,pr)&&getline(f,pt)){auto& pk=w=="A"?pa:pb;auto C=cip(ct);if(mi!="-")C=pvac::ct_sub(pk,C,cip(mi));auto p=d64(pr);bool ok=false,no=true;
  if(kind=="range"){auto test=[&](vector<uint8_t> q){try{auto R=pvac_ser::deserialize_amount_range_proof(q.data(),q.size());return pvac::verify_zero_amount_range(pk,C,R,rule,true);}catch(const exception& e){if(getenv("WHY"))puts(e.what());return false;}};ok=test(p);auto q=p;q[q.size()/2]^=1;no=test(q);}
  else{pvac_ser::Reader x(p.data(),p.size());auto P=pvac_ser::read_zero_proof_raw(x);auto q=d64(pt);pvac::RistrettoPoint m;memcpy(m.data(),q.data(),32);ok=!x.failed&&pvac::verify_zero_amount(pk,C,P,m,rule,true);auto o=pvac::rist_add(m,pvac::rist_G());no=pvac::verify_zero_amount(pk,C,P,o,rule,true);}
  printf("%s %-6s accepted %d, forged accepted %d\n",w.c_str(),kind.c_str(),ok,no);bad+=!ok||no;n++;}
 printf(bad||n!=7?"SOME FAILED\n":"ALL 7 ACCEPTED BY THE OCTRA NODE CODE\n");}
