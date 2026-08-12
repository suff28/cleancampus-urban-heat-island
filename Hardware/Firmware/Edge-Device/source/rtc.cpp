/**
 * Copyright (c) 2026 Bora Eryilmaz
 */

#include "stm32g0xx.h"

#include "rtc.h"

RTClock::RTClock() {
}

void RTClock::init() const {
  RCC->APBENR1 |= RCC_APBENR1_PWREN; // Enable power interface clock.
  PWR->CR1 |= PWR_CR1_DBP; // Enable access to RTC domain.

  // RTC domain reset.
  RCC->BDCR |= RCC_BDCR_BDRST;
  RCC->BDCR &= ~RCC_BDCR_BDRST;

  // Turn LSI on and wait until ready.
  RCC->CSR |= RCC_CSR_LSION;
  while ((RCC->CSR & RCC_CSR_LSIRDY) == 0) {
  }

  // Set RTC clock source to be LSI and enable it.
  RCC->BDCR |=  RCC_BDCR_RTCSEL_1;
  RCC->BDCR &= ~RCC_BDCR_RTCSEL_0;
  RCC->BDCR |= RCC_BDCR_RTCEN;

  PWR->CR1 &= ~PWR_CR1_DBP; // Disable access to RTC domain.
}


void RTClock::auto_wakeup(uint16_t period) const {
  //RCC->APBENR1 |= RCC_APBENR1_PWREN; // Enable power interface clock.
  RCC->APBENR1 |= RCC_APBENR1_RTCAPBEN; // Enable RTC APB clock.
  PWR->CR1 |= PWR_CR1_DBP; // Enable access to RTC domain.

  // Unlock write protection.
  RTC->WPR = 0xCA;
  RTC->WPR = 0x53;

  RTC->CR &= ~RTC_CR_WUTE; // Disable wake-up timer.

  // Wait until WUTWF is set.
  while ((RTC->ICSR & RTC_ICSR_WUTWF) == 0) {
  }
  RTC->WUTR = period - 1; // Wake-up auto-reload value in seconds.

  // Set wakeup clock to ck_spre (1 Hz).
  RTC->CR &= ~RTC_CR_WUCKSEL;
  RTC->CR |=  RTC_CR_WUCKSEL_2;

  // Wakeup the device upon WakeUp event.
  RTC->CR |= RTC_CR_WUTIE; // Enable wake-up interrupt.
  RTC->CR |= RTC_CR_WUTE; // Enable wake-up timer.

  EXTI->EMR1 |= EXTI_EMR1_EM19;
  //EXTI->IMR1 &= ~EXTI_IMR1_IM19;

  RTC->WPR = 0xFF; // Enable write protection.
  PWR->CR1 &= ~PWR_CR1_DBP; // Disable access to RTC domain.
}

void RTClock::sleep() const {
  SysTick->CTRL &= ~SysTick_CTRL_TICKINT_Msk; // Disable SysTick interrupt.

  //SCB->SCR &= ~SCB_SCR_SLEEPDEEP_Msk;
  SCB->SCR |= SCB_SCR_SLEEPDEEP_Msk;
  SCB->SCR &= ~SCB_SCR_SEVONPEND_Msk;

  // Stop 1 mode
  PWR->CR1 &= ~PWR_CR1_LPMS;
  PWR->CR1 |= PWR_CR1_LPMS_0;

  PWR->CR1 |= PWR_CR1_DBP; // Enable access to RTC domain.
  RTC->SCR |= RTC_SCR_CWUTF; // Clear WUFT flag.
  PWR->CR1 &= ~PWR_CR1_DBP; // Disable access to RTC domain.

  // Request Wait For Event, clearing pending events first.
  __SEV();
  __WFE();
  __WFE();

  SysTick->CTRL |= SysTick_CTRL_TICKINT_Msk; // Enable SysTick interrupt.
}
