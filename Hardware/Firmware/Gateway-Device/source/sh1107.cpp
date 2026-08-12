/*
 * SH1107 OLED screen device driver.
 *
 * Copyright (c) 2024-2026 Bora Eryilmaz
 */

#include "util.h"
#include "sh1107.h"
#include "font5x7.h"
#include "fonts.h"

sh1107::sh1107(const i2c& device, uint8_t address) : _device(device), _address(address) {
  constexpr uint8_t data[] = {
    display_off,
    set_display_clock_divide_ratio, 0x51, // fOSC/2
    set_memory_addressing_mode | 0x00, // Page addressing mode
    set_constrast, 0x4F,
    DC_DC_setting, 0x8A, // External Vpp, 1.0 SF
    set_segment_remap | 0x00, // Normal direction
    set_common_output_scan_direction | 0x00, // From 0 to N-1
    set_display_start_line, 0x00, // Top line
    set_display_offset, 0x00,
    set_discharge_precharge_period, 0x22, // Both 2 DCLK
    set_VCOM_deselect_level, 0x35, //0.77 (POR)
    set_multiplex_ratio, 0x7F,
    set_entire_display_off,
    set_normal_display,
    display_on
  };
  send_command(data, sizeof(data));
  delay_ms(100);
  clear();
}

sh1107::~sh1107() {
}

uint8_t sh1107::clear() {
  const uint8_t data[128]{}; // Initialize every element to 0.
  for (uint8_t i = 0; i < 16; i++) {
    setLocation(i, 0);
    send_data(data, sizeof(data));
  }

  return 0;
}

uint8_t sh1107::sleep() {
  constexpr uint8_t cmd[] = { display_off };
  send_command(cmd, sizeof(cmd));
  return 0;
}

uint8_t sh1107::resume() {
  constexpr uint8_t cmd[] = { display_on };
  send_command(cmd, sizeof(cmd));
return 0;
}

uint8_t sh1107::printAt(uint8_t page, uint8_t col, const char* str, uint8_t len) {
  sFONT* font = &Font12;
  uint16_t width = font->Width;
  uint16_t height = font->Height;
  const uint8_t* table = font->table;

  uint8_t data[width*len]{};
  uint8_t ct = 0;

  setLocation(page, col);
  for (uint8_t i = 0; i < len; i++) {
    uint16_t row = ((uint16_t)str[i] - 32) * height;

    for (uint16_t j = 0; j < width; j++) {
      data[ct] = 0;
      for (uint16_t k = 0; k < 8; k++) {
        data[ct] += (table[row + k] & (1 << (7-j))) ? (1 << k) : 0;
      }
      ct++;
    }
  }
  send_data(data, sizeof(data));

  ct = 0;
  setLocation(page+1, col);
  for (uint8_t i = 0; i < len; i++) {
    uint16_t row = ((uint16_t)str[i] - 32) * height;

    for (uint16_t j = 0; j < width; j++) {
      data[ct] = 0;
      for (uint16_t k = 8; k < height; k++) {
        data[ct] += (table[row + k] & (1 << (7-j))) ? (1 << (k-8)) : 0;
      }
      ct++;
    }
  }

  return send_data(data, sizeof(data));
}

uint8_t sh1107::print(const char* str, uint8_t len) {
  uint8_t data[5*len]{};
  uint8_t ct = 0;

  for (uint8_t i = 0; i < len; i++) {
    uint16_t row = ((uint16_t)str[i] - 32) * 5;

    for (uint16_t j = 0; j < 5; j++) {
      data[ct] = Font5x7[row + j];
      ct++;
    }
  }
  return send_data(data, sizeof(data));
}

uint8_t sh1107::draw_point(uint8_t x, uint8_t y) {
  uint8_t col = x;
  uint8_t page = (y >> 3);
  setLocation(page, col);

  uint8_t current_data[1];
  read_data(current_data, sizeof(current_data));

  uint8_t data[1] = { static_cast<uint8_t>(current_data[0] | (1 << (y%8))) };
  return send_data(data, sizeof(data));
}

uint8_t sh1107::setLocation(uint8_t page, uint8_t col) {
  uint8_t cmd[] = {
    (uint8_t)(set_page_address | page),
    (uint8_t)(set_lower_column_address | (col & 0x0F)),
    (uint8_t)(set_higher_column_address | (col >> 4))
  };
  return send_command(cmd, sizeof(cmd));
}

uint8_t sh1107::readID() {
  // When reading data, the chip will output data immediately after the slave
  // address according to the D/nC bit that was sent during the last write
  // access. Therefore, send a (NOP) command first.
  uint8_t cmd[] = { nop };
  send_command(cmd, sizeof(cmd));

  uint8_t buffer[1];
  _device.read(_address, buffer, sizeof(buffer));
  return buffer[0];
}

uint8_t sh1107::read_data(uint8_t* data, uint8_t size) {
  uint8_t cmd[] = { 0xE0 };
  send_command(cmd, sizeof(cmd));

  uint8_t control_byte = 0x40; // Co = 0, D/nC = 1
  uint8_t buffer[1] = {control_byte};
  _device.write(_address, buffer, sizeof(buffer));

  _device.read(_address, data, sizeof(data));
  _device.read(_address, data, sizeof(data));

  cmd[0] = { 0xEE };
  send_command(cmd, sizeof(cmd));

  return 0;
}

uint8_t sh1107::send_command(const uint8_t* data, uint8_t size) {
  uint8_t control_byte = 0x00; // Co = 0, D/nC = 0
  return send(data, control_byte, size);
}

uint8_t sh1107::send_data(const uint8_t* data, uint8_t size) {
  uint8_t control_byte = 0x40; // Co = 0, D/nC = 1
  return send(data, control_byte, size);
}

uint8_t sh1107::send(const uint8_t* data, uint8_t control_byte, uint8_t size) {
  uint8_t buffer[size+1];

  buffer[0] = control_byte;
  for (uint8_t i = 0; i < size; i++) {
    buffer[i+1] = data[i];
  }

  return _device.write(_address, buffer, sizeof(buffer));
}
