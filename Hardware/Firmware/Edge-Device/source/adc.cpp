/*
 * ADC driver for STM32G031.
 *
 * Copyright (c) 2024-2026 Bora Eryilmaz
 */

#include "stm32g0xx.h"

#include "adc.h"
#include "util.h"

adc::adc() {
    RCC->APBENR2 |= RCC_APBENR2_ADCEN; // Enable ADC clock.
    ADC1->CR |= ADC_CR_ADVREGEN; // Enable ADC voltage regulator.
    delay_ms(1); // Need to wait 20 us (t_ADCVREG_SETUP)

    disable();
    calibrate();
    set_clock();
    enable();
}

adc::~adc() {
    disable();
    ADC1->CR &= ~ADC_CR_ADVREGEN; // Disable ADC voltage regulator.
    RCC->APBENR2 &= ~RCC_APBENR2_ADCEN; // Disable ADC clock.
}

void adc::enable() {
    const bool aden = (ADC1->CR & ADC_CR_ADEN) == ADC_CR_ADEN;
    if (aden) {
        return;
    }

    ADC1->ISR |= ADC_ISR_ADRDY; // Clear by setting to 1.
    ADC1->CR |= ADC_CR_ADEN;
    while ((ADC1->ISR & ADC_ISR_ADRDY) == 0) {}
}

void adc::disable() {
    const bool aden = (ADC1->CR & ADC_CR_ADEN) == ADC_CR_ADEN;
    if (!aden) {
        return;
    }

    // Stop any ongoing conversion, if needed.
    const bool adstart = (ADC1->CR & ADC_CR_ADSTART) == ADC_CR_ADSTART;
    if (adstart) {
        // Only write to ADSTP if ADEN=1, ADSTART=1, and ADDIS=0.
        ADC1->CR |= ADC_CR_ADSTP; // Stop conversion.
        while ((ADC1->CR & ADC_CR_ADSTP) == ADC_CR_ADSTP) {}
    }

    ADC1->CR |= ADC_CR_ADDIS;
    while ((ADC1->CR & ADC_CR_ADEN) == ADC_CR_ADEN) {}
    ADC1->ISR |= ADC_ISR_ADRDY; // Clear by setting to 1.
}

uint8_t adc::calibrate() {
    const bool aden = (ADC1->CR & ADC_CR_ADEN) == ADC_CR_ADEN;
    const bool advregen = (ADC1->CR & ADC_CR_ADVREGEN) == ADC_CR_ADVREGEN;
    const bool dmaen = (ADC1->CFGR1 & ADC_CFGR1_DMAEN) == ADC_CFGR1_DMAEN;

    if (aden || !advregen || dmaen) {
        return -1;
    }

    ADC1->CR |= ADC_CR_ADCAL;
    while ((ADC1->CR & ADC_CR_ADCAL) == ADC_CR_ADCAL) {}

    return 0;
}

uint8_t adc::set_clock() {
    const bool adcal = (ADC1->CR & ADC_CR_ADCAL) == ADC_CR_ADCAL;
    const bool adstart = (ADC1->CR & ADC_CR_ADSTART) == ADC_CR_ADSTART;
    const bool adstp = (ADC1->CR & ADC_CR_ADSTP) == ADC_CR_ADSTP;
    const bool addis = (ADC1->CR & ADC_CR_ADDIS) == ADC_CR_ADDIS;
    const bool aden = (ADC1->CR & ADC_CR_ADEN) == ADC_CR_ADEN;

    if (adcal || adstart || adstp || addis || aden) {
        return -1;
    }

    // For SYSCLK = 16 MHz, set ADC clock to SYSCLK/256 = 62.5kHz (16us).
    ADC1_COMMON->CCR |= ADC_CCR_PRESC_3 | ADC_CCR_PRESC_1 | ADC_CCR_PRESC_0;

    // For 16 MHz system clock, set sampling rate to 512us.
    // 12.5 + 19.5 = 32 ADC clock cycles.
    ADC1->SMPR |= ADC_SMPR_SMP1_2;

    // Oversampler at 16 x 512us = 8.192 ms.
    ADC1->CFGR2 |= ADC_CFGR2_OVSE;
    ADC1->CFGR2 |= ADC_CFGR2_OVSS_2; // 4-bit right shift.
    ADC1->CFGR2 |= ADC_CFGR2_OVSR_1 | ADC_CFGR2_OVSR_0; // 16x oversampling.

    return 0;
}

void adc::start() {
    configure_DMA();

    // Continuous conversion mode.
    ADC1->CFGR1 |= ADC_CFGR1_CONT;

    ADC1_COMMON->CCR |= ADC_CCR_TSEN | ADC_CCR_VREFEN | ADC_CCR_VBATEN;

    ADC1->ISR &= ~ADC_ISR_CCRDY; // Clear before configuring the channels
    ADC1->CHSELR |= ADC_CHSELR_CHSEL4 | ADC_CHSELR_CHSEL12 | ADC_CHSELR_CHSEL13 | ADC_CHSELR_CHSEL14;
    while ((ADC1->ISR & ADC_ISR_CCRDY) == 0) {}

    // Enable DMA in circular mode.
    ADC1->CFGR1 |= ADC_CFGR1_DMAEN;
    ADC1->CFGR1 |= ADC_CFGR1_DMACFG;

    ADC1->CR |= ADC_CR_ADSTART;
}

void adc::configure_DMA() {
    RCC->AHBENR |= RCC_AHBENR_DMA1EN;

    DMA1_Channel1->CPAR = (uint32_t) &(ADC1->DR); // Peripheral register address

    DMA1_Channel1->CMAR = (uint32_t) &_data; // Memory register address

    DMA1_Channel1->CNDTR = NUM_CHANNELS; // Transfer seven 16-bit words.

    DMA1_Channel1->CCR &= ~DMA_CCR_PL;  // Low priority

    DMA1_Channel1->CCR &= ~DMA_CCR_DIR; // Peripheral to memory transfers.

    DMA1_Channel1->CCR &= ~DMA_CCR_MEM2MEM; // No memory-to-memory transfer.

    DMA1_Channel1->CCR |= DMA_CCR_CIRC; // Circular mode

    DMA1_Channel1->CCR &= ~DMA_CCR_PINC; // Peripheral not incremented.

    DMA1_Channel1->CCR |= DMA_CCR_MINC; // Memory incremented.

    DMA1_Channel1->CCR |= DMA_CCR_PSIZE_0; // 16-bit peripheral data.

    DMA1_Channel1->CCR |= DMA_CCR_MSIZE_0; // 16-bit memory data.

    // Map ADC to DMA Channel 0 (DMA request MUX input 5).
    DMAMUX1_Channel0->CCR |= DMAMUX_CxCR_DMAREQ_ID_2 | DMAMUX_CxCR_DMAREQ_ID_0;

    // Activate the channel
    DMA1_Channel1->CCR |= DMA_CCR_EN;
}

double adc::read_LiPo_voltage() {
    double Vlipo_adc = static_cast<double>(_data[0]);
    double Vlipo = read_reference_voltage() * Vlipo_adc / 4096.0;
    return Vlipo;
}

double adc::read_temperature() {
    double Vts_adc = static_cast<double>(_data[1]);
    double ts_data = read_reference_voltage() * Vts_adc / VREF_CHARAC;
    double T = (TS_CAL2_TEMP - TS_CAL1_TEMP) / (static_cast<double>(TS_CAL2) - static_cast<double>(TS_CAL1)) *
        (ts_data - static_cast<double>(TS_CAL1)) + TS_CAL1_TEMP;
    return T;
}

double adc::read_reference_voltage() {
    double Vref_adc = static_cast<double>(_data[2]);
    double Vref = VREF_CHARAC * static_cast<double>(VREFINT_CAL) / Vref_adc;
    return Vref;
}

double adc::read_battery_voltage() {
    double Vbat_adc = static_cast<double>(_data[3]);
    constexpr double gain = 3.0; // To compensate for voltage divider circuit.
    double Vbat = gain * read_reference_voltage() * Vbat_adc / 4096.0;
    return Vbat;
}
