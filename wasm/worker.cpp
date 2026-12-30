// Adapted from Octra WebCLI 0.07.00. See public/OCTRA-LICENSE.
#include <openssl/sha.h>
#include "lib/pvac_bridge.hpp"
#include "lib/stealth.hpp"
#include "lib/tx_signing.hpp"
#include "lib/pvac_migration.hpp"
#include <chrono>
#include <deque>
#include <map>
#include <mutex>
#include <thread>
extern "C" void veil_ready();
using namespace octra;
using json=nlohmann::json;
using namespace std;
#define require_ok(ok) do {if(!(ok))throw runtime_error("Octra check " + to_string(__LINE__));}while(0)

string b64(const uint8_t* v){return base64_encode(v,32);}
string kat(){uint8_t v[16];pvac_aes_kat(v);return hex_encode(v,16);}
// Opening a wallet takes seconds, so an opened one is kept until the page ends
// this worker. Every operation works on its own copy.
unique_ptr<PvacBridge> opened(const string& seed,const string& registered){
 static mutex lock;static map<string,unique_ptr<PvacBridge>> wallets;
 const lock_guard<mutex> hold(lock);
 auto& wallet=wallets[seed+registered];
 if(!wallet){
  auto fresh=make_unique<PvacBridge>();
  require_ok(registered.empty()?fresh->init(seed):fresh->init_registered(seed,registered));
  wallet=move(fresh);
 }
 return wallet->snapshot();
}
using Cipher=unique_ptr<void,decltype(&pvac_free_cipher)>;
array<uint8_t,32> bytes32(const string& text){
 auto raw=base64_decode(text);require_ok(raw.size()==32);
 array<uint8_t,32> out;copy(raw.begin(),raw.end(),out.begin());return out;
}
Cipher cipher_of(PvacBridge& p,const string& text){
 Cipher ct(p.decode_cipher(text),&pvac_free_cipher);require_ok(ct);return ct;
}
// One independent piece of a proof: the amount, or its range. "minus" proves a
// balance after a withdrawal.
json piece(PvacBridge& p,const json& in){
 const auto raw=stoull(in.at("raw").get<string>());const auto blind=bytes32(in.at("blind"));
 auto ct=cipher_of(p,in.at("cipher"));
 if(in.contains("minus")){
  auto spent=cipher_of(p,in.at("minus"));
  ct=Cipher(p.ct_sub(ct.get(),spent.get()),&pvac_free_cipher);require_ok(ct);
 }
 require_ok(p.decrypt(ct.get())==raw);
 const bool range=in.at("kind")=="range";
 const auto point=p.pedersen_commit(raw,blind.data());
 unique_ptr<void,decltype(&pvac_free_zero_proof)> proof(
  range?p.make_range_proof(ct.get(),raw,blind.data()):p.make_cipher_proof(ct.get(),raw,blind.data()),&pvac_free_zero_proof);
 require_ok(proof!=nullptr);
 if(in.value("check",true)){veil_ready();require_ok((range?p.verify_range_proof(ct.get(),proof.get(),point):p.verify_cipher_proof(ct.get(),proof.get(),point)));}
 return {{"proof",range?p.encode_cipher_range(proof.get()):p.encode_zero_proof(proof.get())},{"point",b64(point.data())}};
}
// Puts ready pieces into a transaction and signs it. No heavy work.
json assemble(const json& in,const uint8_t sk[64],const string& addr,Transaction& tx,uint64_t raw){
 const auto& x=in.at("pieces");const string op=in.at("kind");
 const auto blind=bytes32(x.at("blind"));json payload;
 if(op=="encrypt"||op=="decrypt"){
  payload={{"cipher",x.at("cipher")},{"amount_commitment",x.at("point")},{"zero_proof",x.at("amount")},{"blinding",b64(blind.data())}};
  if(op=="decrypt")payload["range_proof_balance"]=x.at("left");
  tx.amount=to_string(raw);
 }else if(op=="claim"){
  // The output on the network must be the one these pieces were made for.
  const auto& out=in.at("output");auto ep=base64_decode(out.at("eph_pub"));
  require_ok(ep.size()==32&&out.at("amount_hash")=="keyed_output");
  uint8_t vs[32],vp[32];derive_view_keypair(sk,vs,vp);
  const auto shared=ecdh_shared_secret(vs,ep.data());
  auto dec=decrypt_stealth_amount(shared,out.at("enc_amount"));
  require_ok(dec&&dec->amount==raw&&dec->blinding==blind&&out.at("amount_commitment")==x.at("point"));
  const auto secret=compute_claim_secret(shared);
  payload={{"version",5},{"output_id",out.at("id")},{"claim_cipher",x.at("cipher")},{"commitment",x.at("commitment")},{"claim_secret",hex_encode(secret.data(),32)},{"zero_proof",x.at("amount")}};
 }else if(op=="stealth"){
  auto recipient=base64_decode(in.at("pubB"));uint8_t vp[32],es[32],eph[32];
  require_ok(recipient.size()==32&&derive_address_from_pubkey(recipient.data())==in.at("octB")&&ed25519_pub_to_x25519(recipient.data(),vp));
  random_bytes(es,32);crypto_scalarmult_base(eph,es);const auto shared=ecdh_shared_secret(es,vp);
  tx.to_="stealth";
  auto tag=compute_stealth_tag(shared);auto claim=compute_claim_pub(compute_claim_secret(shared),in.at("octB"));
  payload={{"version",5},{"delta_cipher",x.at("cipher")},{"commitment",x.at("commitment")},{"eph_pub",b64(eph)},{"stealth_tag",hex_encode(tag.data(),16)},{"enc_amount",encrypt_stealth_amount(shared,raw,blind.data())},{"claim_pub",hex_encode(claim.data(),32)},{"amount_commitment",x.at("point")},{"send_zero_proof",x.at("amount")},{"range_proof_delta",x.at("sent")},{"range_proof_balance",x.at("left")}};
 }else throw runtime_error("Invalid operation");
 return payload;
}
json run(const json& in){
#if defined(__EMSCRIPTEN__) && !defined(__EMSCRIPTEN_PTHREADS__)
 pvac_set_lanes(1);
#else
 pvac_set_lanes(in.value("lanes",4));
#endif
 const auto seed=base64_decode(in.at("seed").get<string>());
 require_ok(seed.size()==32);
 uint8_t sk[64],pk[32];keypair_from_seed(seed.data(),sk,pk);
 string addr=derive_address_from_pubkey(pk),op=in.at("op");
 if(op=="identity")return {{"address",addr},{"public_key",b64(pk)},{"kat",kat()},{"balanceSig",sign_balance_request(addr,sk)}};
 Transaction tx{};
 tx.from=tx.to_=addr;tx.public_key=b64(pk);tx.op_type=op;
 tx.ou=in.value("fee","0");tx.nonce=in.value("nonce",0);tx.amount="0";
 require_ok(op=="cipher"||op=="piece"||(tx.nonce>0&&tx.ou!="0"));
 auto raw=stoull(in.value("raw","0"));
 if(op=="standard"){
  tx.to_=in.at("to");tx.amount=to_string(raw);
 }else if(op=="call"){
  tx.to_="oct5MrNfjiXFNRDLwsodn8Zm9hDKNGAYt3eQDCQ52bSpCHq";
  tx.encrypted_data="lock_to_eth";tx.message=json::array({in.at("dest")}).dump();tx.amount=to_string(raw);
 }else if(op=="seal"){
  require_ok(raw>0&&raw<=INT64_MAX);tx.op_type=in.at("kind");
  tx.encrypted_data=assemble(in,sk,addr,tx,raw).dump();
 }else{
 const auto& policy=in.at("policy");
 require_ok(policy.at("address")==addr);
 auto wallet=opened(b64(seed.data()),op=="key_switch"?"":in.at("registered").get<string>());
 PvacBridge& p=*wallet;
 p.proof_policy(proof_policy(policy));
 if(op=="cipher"){
  require_ok(raw>0&&raw<=INT64_MAX);uint8_t salt[32];random_bytes(salt,32);
  Cipher ct(p.encrypt(raw,salt),&pvac_free_cipher);require_ok(ct);
  return {{"cipher",p.encode_proven_cipher(ct.get())},{"commitment",b64(p.commit_ct(ct.get()).data())}};
 }
 if(op=="piece")return piece(p,in);
 json payload;
 uint8_t blind[32],entropy[32];random_bytes(blind,32);random_bytes(entropy,32);
 array<uint8_t,32> cs{},shared{};
 uint8_t eph[32];
 if(op=="key_switch"){
  auto entry=policy.at("wallet_entry");
  require_ok(entry.at("chain_id")=="octra-mainnet"&&entry.at("domain")=="octra-mainnet"&&(p.proof_policy()&2));
  tx.message="wallet_entry";raw=0;
  string owner="octra:pvac:key_owner";owner.push_back(0);owner+=addr;
  SHA256((const uint8_t*)owner.data(),owner.size(),blind);
 }else require_ok(raw>0&&raw<=INT64_MAX);
 if(op=="claim"){
  const auto& out=in.at("output");
  auto ep=base64_decode(out.at("eph_pub"));require_ok(ep.size()==32&&out.at("amount_hash")=="keyed_output");
  uint8_t vs[32],vp[32];derive_view_keypair(sk,vs,vp);
  shared=ecdh_shared_secret(vs,ep.data());
  auto dec=decrypt_stealth_amount(shared,out.at("enc_amount"));
  require_ok(dec&&dec->amount==raw);
  memcpy(blind,dec->blinding.data(),32);
  cs=compute_claim_secret(shared);
  require_ok(b64(p.pedersen_commit(raw,blind).data())==out.at("amount_commitment"));
 }
 if(op=="stealth"){
  auto recipient=base64_decode(in.at("pubB"));uint8_t vp[32],es[32];
  require_ok(recipient.size()==32&&derive_address_from_pubkey(recipient.data())==in.at("octB")&&ed25519_pub_to_x25519(recipient.data(),vp));
  random_bytes(es,32);crypto_scalarmult_base(eph,es);shared=ecdh_shared_secret(es,vp);
 }
 auto ct=p.encrypt(raw,entropy);require_ok(ct);
 auto amount=p.pedersen_commit(raw,blind);
 auto proof=p.make_cipher_proof(ct,raw,blind);
 require_ok(proof&&p.verify_cipher_proof(ct,proof,amount));
 const auto z=p.encode_zero_proof(proof),cipher=p.encode_proven_cipher(ct);
 p.free_zero_proof(proof);
 if(op=="key_switch"){
  payload={{"aes_kat",kat()},{"new_pubkey",p.serialize_pubkey_b64()},{"owner_cipher",cipher},{"owner_proof",z}};
 }else if(op=="claim"){
  payload={{"version",5},{"output_id",in.at("output").at("id")},{"claim_cipher",cipher},{"commitment",b64(p.commit_ct(ct).data())},{"claim_secret",hex_encode(cs.data(),32)},{"zero_proof",z}};
 }else if(op=="encrypt"||op=="decrypt"){
  payload={{"cipher",cipher},{"amount_commitment",b64(amount.data())},{"zero_proof",z},{"blinding",b64(blind)}};
  tx.amount=to_string(raw);
 }else if(op=="stealth"){
  tx.to_="stealth";
  auto tag=compute_stealth_tag(shared);auto claim=compute_claim_pub(compute_claim_secret(shared),in.at("octB"));
  payload={{"version",5},{"delta_cipher",cipher},{"commitment",b64(p.commit_ct(ct).data())},{"eph_pub",b64(eph)},{"stealth_tag",hex_encode(tag.data(),16)},{"enc_amount",encrypt_stealth_amount(shared,raw,blind)},{"claim_pub",hex_encode(claim.data(),32)},{"amount_commitment",b64(amount.data())},{"send_zero_proof",z}};
 }else throw runtime_error("Invalid operation");
 if(op=="decrypt"||op=="stealth"){
  auto current=in.at("current").get<string>();int64_t amount_now=0;
  require_ok(p.try_get_balance(current,amount_now)&&amount_now>=0&&uint64_t(amount_now)==raw);
  auto prev=p.decode_cipher(current);require_ok(prev);
  auto after=p.ct_sub(prev,ct);require_ok(after);
  auto range=[&](pvac_cipher c,uint64_t value){
   uint8_t r[32];random_bytes(r,32);
   auto v=p.make_range_proof(c,value,r);
   require_ok(v&&p.verify_range_proof(c,v,p.pedersen_commit(value,r)));
   auto out=p.encode_cipher_range(v);p.free_zero_proof(v);return out;
  };
  if(op=="stealth")payload["range_proof_delta"]=range(ct,raw);
  payload["range_proof_balance"]=range(after,0);
  p.free_cipher(after);p.free_cipher(prev);
 }
 p.free_cipher(ct);
 tx.encrypted_data=payload.dump();
 }
 tx.timestamp=chrono::duration<double>(chrono::system_clock::now().time_since_epoch()).count();
 sign_for_network(tx,sk,{"octra-mainnet","octra-mainnet"},in.at("runtime"));
 return {{"hash",tx_hash(tx)},{"tx",build_tx_json(tx)}};
}
extern "C" const char* execute(const char* args){
 static string result;
 try {result=run(json::parse(args)).dump();}
 catch(const exception& e){result=json({{"error",e.what()}}).dump();}
 return result.c_str();
}

// Several operations at once in one memory. start() returns at once, poll()
// hands over whatever has finished, one JSON text at a time.
static mutex done_lock;
static deque<string> finished;
static void perform(string args){
 json in,out;
 try{in=json::parse(args);out=run(in);}
 catch(const exception& e){out={{"error",e.what()}};}
 catch(...){out={{"error","unknown"}};}
 if(in.is_object()&&in.contains("job"))out["job"]=in["job"];
 const lock_guard<mutex> hold(done_lock);finished.push_back(out.dump());
}
extern "C" int start(const char* args){
#if defined(__EMSCRIPTEN__) && !defined(__EMSCRIPTEN_PTHREADS__)
 perform(args);return 1;
#else
 try{thread(perform,string(args)).detach();return 1;}catch(...){return 0;}
#endif
}
extern "C" const char* poll(){
 static string text;const lock_guard<mutex> hold(done_lock);
 if(finished.empty())return "";
 text=move(finished.front());finished.pop_front();return text.c_str();
}
