from pathlib import Path
p=Path("pvac/include/pvac/crypto/lpn.hpp")
s=p.read_text()
a=s.index('#error "hfhe requires')
b=s.index('#endif',a)
s='#include <openssl/aes.h>\n'+s[:a]+'''// WASM uses OpenSSL instead of architecture-specific AES intrinsics.
struct AesCtr256 {
 AES_KEY key;
 uint64_t counter,buf[2];
 bool has_buf=false;
 void init(const uint8_t bytes[32],uint64_t nonce){
  if(AES_set_encrypt_key(bytes,256,&key)!=0) throw std::runtime_error("AES unavailable");
  counter=nonce;has_buf=false;
 }
 uint64_t next_u64(){
  if(has_buf){has_buf=false;return buf[1];}
  const uint64_t block[2]={counter++,0};
  AES_encrypt((const unsigned char*)block,(unsigned char*)buf,&key);
  has_buf=true;return buf[0];
 }
 void fill_u64(uint64_t* out,size_t n){for(size_t i=0;i<n;++i)out[i]=next_u64();}
'''+s[s.index('    inline uint64_t bounded'):s.index('#elif PVAC_USE_ARM_AES')]+s[b:]
p.write_text(s)
