/**
 *
 *
 * Copyright (c) 2022 Bora Eryilmaz
 */

#include "util.h"

static volatile uint32_t ms_ticks = 0;

void SysTick_Handler(void) {
  ms_ticks++;
}

uint32_t millis(void) {
  return ms_ticks;
}

void delay_ms(uint32_t delay) {
  const uint32_t start = ms_ticks;
  while ((ms_ticks - start) < delay) {}
}

