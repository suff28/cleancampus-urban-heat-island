/**
 * SH1107 OLED screen device driver.
 *
 * Copyright (c) 2024-2025 Bora Eryilmaz
 */

#ifndef SH1107_H
#define SH1107_H

#include <stdint.h>

#include "i2c.h"

class sh1107 {
public:
  sh1107(const i2c& device, uint8_t address);
  ~sh1107();

  uint8_t readID();
  uint8_t setLocation(uint8_t page, uint8_t col);

  uint8_t clear();
  uint8_t sleep();
  uint8_t resume();

  uint8_t print(const char* str, uint8_t len);
  uint8_t printAt(uint8_t page, uint8_t col, const char* str, uint8_t len);
  uint8_t draw_point(uint8_t x, uint8_t y);

  uint8_t read_data(uint8_t* data, uint8_t size);
  uint8_t send_data(const uint8_t* data, uint8_t size);
  uint8_t send_command(const uint8_t* data, uint8_t size);

private:
  i2c _device;
  uint8_t _address;

  uint8_t send(const uint8_t* data, uint8_t control_byte, uint8_t size);

  // SH1107 parameters
  static constexpr uint8_t set_lower_column_address = 0x00; // to 0x0F
  static constexpr uint8_t set_higher_column_address = 0x10; // to 0x1F
  static constexpr uint8_t set_memory_addressing_mode = 0x20;
  static constexpr uint8_t set_constrast = 0x80;
  static constexpr uint8_t set_segment_remap = 0xA0;
  static constexpr uint8_t set_entire_display_off = 0xA4;
  static constexpr uint8_t set_entire_display_on = 0xA5;
  static constexpr uint8_t set_normal_display = 0xA6;
  static constexpr uint8_t set_reverse_display = 0xA7;
  static constexpr uint8_t set_multiplex_ratio = 0xA8;
  static constexpr uint8_t DC_DC_setting = 0xAD;
  static constexpr uint8_t display_off = 0xAE;
  static constexpr uint8_t display_on = 0xAF;
  static constexpr uint8_t set_page_address = 0xB0; // to 0xBF
  static constexpr uint8_t set_common_output_scan_direction = 0xC0;
  static constexpr uint8_t set_display_offset = 0xD3;
  static constexpr uint8_t set_display_clock_divide_ratio = 0xD5;
  static constexpr uint8_t set_discharge_precharge_period = 0xD9;
  static constexpr uint8_t set_VCOM_deselect_level = 0xDB;
  static constexpr uint8_t set_display_start_line = 0xDC;
  static constexpr uint8_t nop = 0xE3;
};

#endif
