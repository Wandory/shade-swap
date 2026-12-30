import subprocess,json,base64,time,sys
p=subprocess.Popen([sys.argv[1]],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
def run(**args):
 t=time.monotonic()
 print(json.dumps(args),file=p.stdin,flush=True)
 r=json.loads(p.stdout.readline())
 print(args['op'],round(time.monotonic()-t,1),r.get('error','ok'),flush=True)
 assert not r.get('error')
 return r if 'tx' not in r else json.loads(r['tx']['encrypted_data'])
def profile(i):
 s=base64.b64encode(bytes([i])*32).decode()
 u=run(seed=s,op='identity')
 domain='octra-mainnet'
 a=dict(seed=s,nonce=1,fee='5000',raw='123456',runtime=dict(chain_id=domain,tx_signing=dict(mode='opening',domain=domain)),policy=dict(address=u['address'],proof_math='wide',proof_key=True,wallet_entry=dict(chain_id=domain,domain=domain)))
 a['registered']=run(op='key_switch',**a)['new_pubkey']
 return a,u
a,x=profile(1)
b,y=profile(2)
enc=run(op='encrypt',**a)
out=run(op='stealth',current=enc['cipher'],pubB=y['public_key'],octB=y['address'],**a)
claim=run(op='claim',output=dict(**out,id=10,amount_hash='keyed_output'),**b)
dec=run(op='decrypt',current=claim['claim_cipher'],**b)
print('OK')
