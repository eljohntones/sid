// Motor de sonido del tracker («Componer»): tres chips reales a los que se les escriben
// registros uno a uno, como haría el programa de música de la máquina.
//   0 = SID del Commodore 64 (reSIDfp, 6581 u 8580)
//   1 = AY-3-8910/8912 y YM2149 (ayumi): Amstrad CPC, ZX Spectrum 128, Atari ST
//   2 = APU de la Game Boy (game-music-emu)
// El secuenciador vive en JavaScript (tracker/secuenciador.js): en cada fotograma escribe
// registros con motor_reg y pide muestras con motor_generar.
// Para el osciloscopio por voz se pueden encender copias del chip que solo dejan oír una voz.
#include <cstdint>
#include <cstring>
#include <cmath>
#include <vector>
#include <memory>

#include "residfp/SID.h"
#include "gme/Gb_Apu.h"
#include "gme/Multi_Buffer.h"
extern "C" {
#include "../cpc/ayumi.h"
}

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define API extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define API extern "C"
#endif

namespace {

struct Chip {
  virtual ~Chip() {}
  virtual void escribir(int reg, int val) = 0;
  // Genera n fotogramas estéreo (int16 intercalados).
  virtual void generar(int16_t* out, int n) = 0;
};

inline int16_t recorta(double v) { return (int16_t)(v > 32767 ? 32767 : v < -32768 ? -32768 : v); }

// ---------- SID ----------
struct ChipSID : Chip {
  reSIDfp::SID sid;
  std::vector<int16_t> tmp;
  int solo;  // -1: todas las voces; 0-2: solo esa voz (osciloscopio)
  ChipSID(int modelo, int rate, bool ntsc, int solo_, bool rapido) : solo(solo_) {
    sid.setChipModel(modelo ? reSIDfp::CSG8580 : reSIDfp::MOS6581);
    sid.setSamplingParameters(ntsc ? 1022727.0 : 985248.0, rapido ? reSIDfp::DECIMATE : reSIDfp::RESAMPLE, rate);
    sid.reset();
    sid.write(0x18, 0x0F);
  }
  void escribir(int reg, int val) override {
    reg &= 0x1F;
    // En las copias del osciloscopio, las demás voces conservan puerta, sincronía y anillo
    // pero pierden la forma de onda: siguen modulando a la voz que se oye, sin sonar.
    if (solo >= 0 && (reg == 4 || reg == 11 || reg == 18) && reg / 7 != solo) val &= 0x0F;
    sid.write(reg, (uint8_t)val);
  }
  void generar(int16_t* out, int n) override {
    if ((int)tmp.size() < n) tmp.resize(n);
    sid.clock(tmp.data(), n);
    for (int i = 0; i < n; i++) out[i * 2] = out[i * 2 + 1] = tmp[i];
  }
};

// ---------- AY / YM ----------
struct ChipAY : Chip {
  struct ayumi ay;
  uint8_t r[16];
  int solo;
  ChipAY(int variante, int rate, int solo_) : solo(solo_) {
    // 0 = Amstrad CPC (1 MHz, estéreo ABC), 1 = ZX Spectrum 128 (1,7734 MHz, mono), 2 = Atari ST (YM2149, 2 MHz, mono)
    double reloj = variante == 1 ? 1773400.0 : variante == 2 ? 2000000.0 : 1000000.0;
    ayumi_configure(&ay, variante == 2, reloj, rate);
    for (int c = 0; c < 3; c++) ayumi_set_pan(&ay, c, variante == 0 ? 0.25 + 0.25 * c : 0.5, 0);
    memset(r, 0, sizeof r); r[7] = 0x3F;
    for (int i = 0; i < 14; i++) aplicar(i);
  }
  void aplicar(int reg) {
    if (reg < 6) { int c = reg / 2; ayumi_set_tone(&ay, c, r[c * 2] | ((r[c * 2 + 1] & 15) << 8)); }
    else if (reg == 6) ayumi_set_noise(&ay, r[6] & 31);
    else if (reg == 11 || reg == 12) ayumi_set_envelope(&ay, r[11] | (r[12] << 8));
    else if (reg == 13) ayumi_set_envelope_shape(&ay, r[13] & 15);
    if (reg == 7 || (reg >= 8 && reg <= 10)) {
      for (int c = 0; c < 3; c++) {
        bool mudo = solo >= 0 && c != solo;
        ayumi_set_mixer(&ay, c, mudo ? 1 : (r[7] >> c) & 1, mudo ? 1 : (r[7] >> (c + 3)) & 1, mudo ? 0 : (r[8 + c] >> 4) & 1);
        ayumi_set_volume(&ay, c, mudo ? 0 : r[8 + c] & 15);
      }
    }
  }
  void escribir(int reg, int val) override {
    reg &= 15; if (reg > 13) return;
    r[reg] = (uint8_t)val; aplicar(reg);
  }
  void generar(int16_t* out, int n) override {
    for (int i = 0; i < n; i++) {
      ayumi_process(&ay); ayumi_remove_dc(&ay);
      out[i * 2] = recorta(ay.left * 0.7 * 32767); out[i * 2 + 1] = recorta(ay.right * 0.7 * 32767);
    }
  }
};

// ---------- Game Boy ----------
struct ChipGB : Chip {
  Gb_Apu apu;
  Stereo_Buffer buf;
  double ciclosPorMuestra, resto = 0;
  ChipGB(int rate, int solo) {
    buf.set_sample_rate(rate, 250);
    buf.clock_rate(4194304);
    apu.output(buf.center(), buf.left(), buf.right());
    if (solo >= 0) for (int c = 0; c < 4; c++) if (c != solo) apu.osc_output(c, nullptr);
    apu.reset();
    apu.write_register(0, 0xFF26, 0x80);  // encendido
    apu.write_register(0, 0xFF24, 0x77);  // volumen general al máximo
    apu.write_register(0, 0xFF25, 0xFF);  // las cuatro voces por los dos altavoces
    ciclosPorMuestra = 4194304.0 / rate;
  }
  void escribir(int reg, int val) override {
    unsigned dir = 0xFF10 + (reg & 0x3F);
    apu.write_register(0, dir, val & 0xFF);
  }
  void generar(int16_t* out, int n) override {
    int hechas = 0;
    while (hechas < n) {
      int quedan = n - hechas;
      // Se avanza por tramos que el búfer pueda guardar.
      int tramo = quedan > 4096 ? 4096 : quedan;
      double c = tramo * ciclosPorMuestra + resto;
      blip_time_t t = (blip_time_t)c; resto = c - t;
      apu.end_frame(t); buf.end_frame(t);
      long leidas = buf.read_samples(out + hechas * 2, tramo * 2) / 2;
      if (leidas <= 0) { for (int i = hechas * 2; i < n * 2; i++) out[i] = 0; return; }
      hechas += (int)leidas;
    }
  }
};

std::unique_ptr<Chip> principal;
std::vector<std::unique_ptr<Chip>> voces;
std::vector<int16_t> salidaVoces, tmpVoces;
int maquina = 0, rate = 44100, variante = 0, numVoces = 3;
bool osc = false;

Chip* crear(int solo, bool rapido) {
  if (maquina == 1) return new ChipAY(variante, rapido ? rate : rate, solo);
  if (maquina == 2) return new ChipGB(rate, solo);
  return new ChipSID(variante & 1, rate, (variante & 2) != 0, solo, rapido);
}

}  // namespace

// maquina: 0 SID, 1 AY, 2 Game Boy. variante: SID bit0 = 8580, bit1 = NTSC; AY 0 CPC, 1 Spectrum, 2 Atari ST.
API int motor_configurar(int maq, int r, int v) {
  maquina = maq; rate = r; variante = v;
  numVoces = maquina == 2 ? 4 : 3;
  principal.reset(crear(-1, false));
  voces.clear();
  if (osc) for (int i = 0; i < numVoces; i++) voces.emplace_back(crear(i, true));
  return numVoces;
}

API void motor_reg(int reg, int val) {
  if (!principal) return;
  principal->escribir(reg, val);
  for (auto& v : voces) v->escribir(reg, val);
}

// Enciende o apaga las copias del osciloscopio. Al encenderlas empiezan en silencio:
// el secuenciador vuelve a escribir todos los registros en el siguiente fotograma.
API void motor_osciloscopio(int on) {
  osc = on != 0;
  voces.clear();
  if (osc && principal) for (int i = 0; i < numVoces; i++) voces.emplace_back(crear(i, true));
}

API int motor_generar(int16_t* out, int n) {
  if (!principal) { memset(out, 0, n * 4); return n; }
  principal->generar(out, n);
  if (osc && !voces.empty()) {
    if ((int)tmpVoces.size() < n * 2) tmpVoces.resize(n * 2);
    if ((int)salidaVoces.size() < n * numVoces) salidaVoces.resize(n * numVoces);
    for (int v = 0; v < (int)voces.size(); v++) {
      voces[v]->generar(tmpVoces.data(), n);
      for (int i = 0; i < n; i++) salidaVoces[v * n + i] = tmpVoces[i * 2];
    }
  }
  return n;
}

// Muestras de la última llamada a motor_generar, voz tras voz (n por voz).
API int16_t* motor_voces() { return salidaVoces.data(); }
