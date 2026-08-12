/**
 *
 *
 * Copyright (c) 2022 Bora Eryilmaz
 */

#ifndef UTIL_H
#define UTIL_H

#include <stdint.h>

extern "C" void SysTick_Handler(void);
uint32_t millis(void);
void delay_ms(uint32_t delay);

#endif

