/*
 * ADC driver for STM32G031.
 *
 * Copyright (c) 2024-2026 Bora Eryilmaz
 */

#ifndef ADC_H
#define ADC_H

uint16_t *const VREFINT_CAL_ADDR = reinterpret_cast<uint16_t*>(0x1FFF75AAU);
const uint16_t VREFINT_CAL = *VREFINT_CAL_ADDR;
constexpr double VREF_CHARAC = 3.0; // +/-10mV and 30C (+/-5C)

uint16_t *const TS_CAL1_ADDR = reinterpret_cast<uint16_t*>(0x1FFF75A8U);
const uint16_t TS_CAL1 = *TS_CAL1_ADDR;
constexpr double TS_CAL1_TEMP = 30.0; // +/-5C

uint16_t *const TS_CAL2_ADDR = reinterpret_cast<uint16_t*>(0x1FFF75CAU);
const uint16_t TS_CAL2 = *TS_CAL2_ADDR;
constexpr double TS_CAL2_TEMP = 130.0; // +/-5C

class adc {
public:
  adc();
  ~adc();

  void enable();
  void disable();
  void start();

  double read_reference_voltage();
  double read_LiPo_voltage();
  double read_battery_voltage();
  double read_temperature();

private:
  uint8_t calibrate();
  uint8_t set_clock();
  void configure_DMA();

public:
  static constexpr uint8_t NUM_CHANNELS = 4;
  volatile uint16_t _data[NUM_CHANNELS] = {0};
};

#endif
