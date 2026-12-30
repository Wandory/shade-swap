# 64-bit wide multiplications for WebAssembly. A compiler turns each one into a
# library call there. These are the same numbers, written with 32-bit halves.
from pathlib import Path
import re
def edit(p, pairs):
    p=Path(p); s=p.read_text()
    for a,b in pairs:
        assert s.count(a)==1,(str(p),s.count(a),a[:70]); s=s.replace(a,b)
    p.write_text(s)
edit("pvac/include/pvac/core/field.hpp",[
("static constexpr uint64_t MASK63 = 0x7FFFFFFFFFFFFFFFULL;\n","""static constexpr uint64_t MASK63 = 0x7FFFFFFFFFFFFFFFULL;

inline __attribute__((always_inline)) u128 wide_mul(uint64_t a, uint64_t b) {
#if defined(__wasm__)
    const uint64_t a0 = (uint32_t)a, a1 = a >> 32, b0 = (uint32_t)b, b1 = b >> 32;
    const uint64_t p00 = a0 * b0, p01 = a0 * b1, p10 = a1 * b0, p11 = a1 * b1;
    const uint64_t mid = (p00 >> 32) + (uint32_t)p01 + (uint32_t)p10;
    const uint64_t lo = (mid << 32) | (uint32_t)p00;
    const uint64_t hi = p11 + (p01 >> 32) + (p10 >> 32) + (mid >> 32);
    return ((u128)hi << 64) | lo;
#else
    return (u128)a * (u128)b;
#endif
}
"""),
("    u128 c0 = (u128)a0 * (u128)b0;\n    u128 c1 = (u128)a0 * (u128)b1;\n    u128 c2 = (u128)a1 * (u128)b0;\n    u128 c3 = (u128)a1 * (u128)b1;\n",
 "    u128 c0 = wide_mul(a0, b0);\n    u128 c1 = wide_mul(a0, b1);\n    u128 c2 = wide_mul(a1, b0);\n    u128 c3 = wide_mul(a1, b1);\n"),
])
# ref10 layout: limbs of 26 and 25 bits, products fit 64 bits
def term(k, sq):
    out=[]
    for i in range(10):
        j=(k-i)%10; wrap=i+j>=10
        if sq and i>j: continue
        c=(2 if i%2 and j%2 else 1)*(2 if sq and i!=j else 1)
        left={1:f"f{i}",2:f"d{i}",4:f"q{i}"}[c]
        out.append(f"{left}*{'w' if wrap else ('f' if sq else 'g')}{j}")
    return " + ".join(out)
def body(sq):
    L=[]
    names=[("f","f")]+([] if sq else [("g","g")])
    for v,n in names:
        for i in range(5):
            L.append(f"    const uint64_t {n}{2*i} = {v}.v[{i}] & M26, {n}{2*i+1} = {v}.v[{i}] >> 26;")
    src="f" if sq else "g"
    L.append("    const uint64_t "+", ".join(f"w{i} = {src}{i} * 19" for i in range(10))+";")
    L.append("    const uint64_t "+", ".join(f"d{i} = f{i} * 2" for i in range(10))+";")
    if sq: L.append("    const uint64_t "+", ".join(f"q{i} = f{i} * 4" for i in range(1,10,2))+";")
    for k in range(10): L.append(f"    uint64_t h{k} = {term(k,sq)};")
    L.append("    return fe_carry10(h0, h1, h2, h3, h4, h5, h6, h7, h8, h9);")
    t="\n".join(L)
    # drop unused helpers
    out=[]
    for line in t.split("\n"):
        m=re.match(r"    const uint64_t ((?:[wdq]\d = .*?)(?:, [wdq]\d = .*?)*);$",line)
        if m:
            keep=[p for p in m.group(1).split(", ") if len(re.findall(r"\b"+p.split(" ")[0]+r"\b",t))>1]
            line="    const uint64_t "+", ".join(keep)+";"
        out.append(line)
    return "\n".join(out)
s=Path("pvac/include/pvac/crypto/ristretto255.hpp").read_text()
i=s.index("inline Fe25519 fe_mul(");e=s.index("inline Fe25519 fe_pow2523(")
old=s[i:e]
new="""#if defined(__wasm__)
static constexpr uint64_t M26 = (1ULL << 26) - 1, M25 = (1ULL << 25) - 1;

inline __attribute__((always_inline)) Fe25519 fe_carry10(
    uint64_t h0, uint64_t h1, uint64_t h2, uint64_t h3, uint64_t h4,
    uint64_t h5, uint64_t h6, uint64_t h7, uint64_t h8, uint64_t h9) {
    h1 += h0 >> 26; h0 &= M26;
    h2 += h1 >> 25; h1 &= M25;
    h3 += h2 >> 26; h2 &= M26;
    h4 += h3 >> 25; h3 &= M25;
    h5 += h4 >> 26; h4 &= M26;
    h6 += h5 >> 25; h5 &= M25;
    h7 += h6 >> 26; h6 &= M26;
    h8 += h7 >> 25; h7 &= M25;
    h9 += h8 >> 26; h8 &= M26;
    h0 += 19 * (h9 >> 25); h9 &= M25;
    h1 += h0 >> 26; h0 &= M26;
    // The last carry moves on in the second limb, as in the original.
    const uint64_t v0 = h0 + (h1 << 26);
    return {{v0 & FE_MASK51, h2 + (h3 << 26) + (v0 >> 51), h4 + (h5 << 26),
             h6 + (h7 << 26), h8 + (h9 << 26)}};
}

inline Fe25519 fe_mul(const Fe25519& f, const Fe25519& g) {
"""+body(False)+"""
}

inline Fe25519 fe_sq(const Fe25519& f) {
"""+body(True)+"""
}
#else
"""+old.rstrip()+"""
#endif

"""
s=s[:i]+new+s[e:]
for a,b in [("        u128 prod0 = (u128)hi * 0x5812631a5cf5d3edULL;\n","        u128 prod0 = wide_mul((uint64_t)hi, 0x5812631a5cf5d3edULL) + ((u128)((uint64_t)(hi >> 64) * 0x5812631a5cf5d3edULL) << 64);\n"),
 ("        u128 prod1 = (u128)hi * 0x14def9dea2f79cd6ULL + (prod0 >> 64);\n","        u128 prod1 = wide_mul((uint64_t)hi, 0x14def9dea2f79cd6ULL) + ((u128)((uint64_t)(hi >> 64) * 0x14def9dea2f79cd6ULL) << 64) + (prod0 >> 64);\n"),
 ("carry += (u128)a.v[i] * (u128)b.v[j] + (u128)w[i+j];","carry += wide_mul(a.v[i], b.v[j]) + (u128)w[i+j];")]:
    assert s.count(a)==1,a; s=s.replace(a,b)
Path("pvac/include/pvac/crypto/ristretto255.hpp").write_text(s)
