#include "worker.cpp"
#include <iostream>
int main(){
 uint8_t bytes[32];memset(bytes,1,32);
 PvacBridge p;require_ok(p.init(b64(bytes)));
 cout<<run({{"op","identity"},{"seed",b64(bytes)}})["address"]<<" "<<kat()<<" "<<sha256_hex(p.serialize_pubkey_b64())<<endl;
 string line;
 while(getline(cin,line)){
 auto data=json::parse(line);
 p.proof_policy(3);
 auto cipher=p.decode_cipher(data.at("cipher"));
 require_ok(cipher);
 auto proof=base64_decode(data.at("proof"));
 auto blind=base64_decode(data.at("blind"));
 auto zp=pvac_deserialize_zero_proof(proof.data(),proof.size());
 require_ok(zp&&p.verify_cipher_proof(cipher,zp,p.pedersen_commit(123456,blind.data())));
 cout<<"native verification OK"<<endl;
 }
}
