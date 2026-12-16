package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.TechnicalSettings;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TechnicalSettingsRepository extends JpaRepository<TechnicalSettings, Long> {}
