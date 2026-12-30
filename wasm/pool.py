from pathlib import Path
def edit(p, pairs):
    p=Path(p); s=p.read_text()
    for a,b in pairs:
        assert s.count(a)==1,(str(p),s.count(a),a[:70]); s=s.replace(a,b)
    p.write_text(s)
B="pvac/include/pvac/"
# Same system source, asked for 4 KB at a time instead of 4 bytes.
edit(B+"core/random.hpp",[("#else\n    #include <random>\n#endif\n","#elif defined(__wasm__)\n    #include <wasi/api.h>\n    #include <random>\n#else\n    #include <random>\n#endif\n"),
("inline void csprng_bytes(uint8_t * out, size_t n) {\n","""#if defined(__wasm__)
inline void csprng_refill(uint8_t * out, size_t n) {
    if (__wasi_random_get(out, n) != 0) std::abort();
}
#endif

inline void csprng_bytes(uint8_t * out, size_t n) {
#if defined(__wasm__)
    static thread_local uint8_t pool[4096];
    static thread_local size_t left = 0;
    while (n > 0) {
        if (left == 0) { csprng_refill(pool, sizeof(pool)); left = sizeof(pool); }
        const size_t take = std::min(n, left), at = sizeof(pool) - left;
        std::memcpy(out, pool + at, take);
        // A number is handed out once and leaves nothing behind.
        std::memset(pool + at, 0, take);
        out += take; n -= take; left -= take;
    }
    return;
#endif
""")])
edit(B+"crypto/bulletproofs/generators.hpp",[("public:\n    GeneratorTable() = default;\n","""public:
    GeneratorTable() = default;

    void load(std::vector<RistrettoPoint> g, std::vector<RistrettoPoint> h) const {
        std::lock_guard<std::mutex> lock(mtx_);
        if (g.size() != h.size() || G_.size() >= g.size()) return;
        G_ = std::move(g);
        H_ = std::move(h);
    }
""")])
edit(B+"crypto/bulletproofs/prover_table.hpp",[("class ProverTable {\n    std::mutex lock_;\n    std::shared_ptr<const ProverGenerators> points_;\n\npublic:\n","""class ProverTable {
    std::mutex lock_;
    std::shared_ptr<const ProverGenerators> points_;

public:
    void load(std::shared_ptr<const ProverGenerators> points) {
        const std::lock_guard<std::mutex> guard(lock_);
        if (!points_ || points_->g.size() < points->g.size()) points_ = std::move(points);
    }
    size_t size() {
        const std::lock_guard<std::mutex> guard(lock_);
        return points_ ? points_->g.size() : 0;
    }
""")])
edit(B+"crypto/bulletproofs/ready_points.hpp",[
("    friend class ReadyTable;\n","    ReadyPoints(std::vector<ProverPoint> g, std::vector<ProverPoint> h)\n        : g_(std::move(g)), h_(std::move(h)) {}\n\n    friend class ReadyTable;\n"),
("    std::shared_ptr<const ReadyPoints> get(size_t n) const {","    void load(std::vector<ProverPoint> g, std::vector<ProverPoint> h) {\n        std::lock_guard<std::mutex> lock(build_);\n        const auto held = std::atomic_load(&points_);\n        if (held && held->size() >= g.size()) return;\n        std::shared_ptr<const ReadyPoints> points(new ReadyPoints(std::move(g), std::move(h)));\n        std::atomic_store(&points_, std::move(points));\n    }\n\n    std::shared_ptr<const ReadyPoints> get(size_t n) const {"),
])
# The tables live in the engine's own translation unit.
p=Path("pvac/pvac_c_api.cpp"); s=p.read_text()
s+="""

// The checker can read the prover's points instead of decoding its own.
extern "C" void veil_ready() {
    const size_t n = pvac::bp::prover_table().size();
    if (n == 0 || pvac::bp::ready_table().size() >= n) return;
    const auto points = pvac::bp::prover_table().get(n);
    pvac::bp::ready_table().load(points->g, points->h);
}
"""
p.write_text(s)
